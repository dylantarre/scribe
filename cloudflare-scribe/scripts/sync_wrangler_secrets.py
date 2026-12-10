#!/usr/bin/env python3
"""Sync Cloudflare Worker secrets from the Ansible vault without printing values."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


DEFAULT_ANSIBLE_DIR = Path(__file__).resolve().parents[3] / "ansible"
PROJECT_DIR = Path(__file__).resolve().parents[1]


SECRET_MAP = {
    "OPENROUTER_API_KEY": ["vault_scribe_openrouter_api_key", "vault_drake_openrouter_api_key"],
    "GHOST_ADMIN_API_KEY": ["vault_theneedledrop_ghost_admin_api_key"],
    "AUTOMATION_SECRET": ["vault_scribe_automation_secret"],
    "DISCORD_BOT_TOKEN": ["vault_scribe_discord_bot_token"],
    "DISCORD_GHOST_AUTHOR_MAP": ["vault_scribe_discord_ghost_author_map"],
    "DISCORD_GHOST_AUTHOR_MAP_OVERRIDES": ["vault_scribe_discord_ghost_author_map_overrides"],
    "DISCORD_GHOST_AUTHOR_USERNAME_MAP": ["vault_scribe_discord_ghost_author_username_map"],
    "DISCORD_GHOST_AUTHOR_USERNAME_MAP_OVERRIDES": ["vault_scribe_discord_ghost_author_username_map_overrides"],
    "DISCORD_GHOST_AUTHOR_VERIFIED_MAP": ["vault_scribe_discord_ghost_author_verified_map"],
    "DISCORD_GHOST_AUTHOR_DISABLED_EMAILS": ["vault_scribe_discord_ghost_author_disabled_emails"],
    "YOUTUBE_COOKIES": ["vault_scribe_youtube_cookies"],
    "YOUTUBE_COOKIES_BASE64": ["vault_scribe_youtube_cookies_base64"],
    "INSTAGRAM_GRAPH_ACCESS_TOKEN": ["vault_scribe_instagram_graph_access_token"],
    "X_USER_ACCESS_TOKEN": ["vault_scribe_x_user_access_token"],
    "FACEBOOK_PAGE_ACCESS_TOKEN": ["vault_scribe_facebook_page_access_token"],
}

OPTIONAL_SECRETS = {"YOUTUBE_COOKIES", "YOUTUBE_COOKIES_BASE64", "INSTAGRAM_GRAPH_ACCESS_TOKEN", "X_USER_ACCESS_TOKEN"}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ansible-dir", default=str(DEFAULT_ANSIBLE_DIR), help="Path to ansible repo")
    parser.add_argument("--host", default="docker-port-vm", help="Ansible host that receives the current scribe env")
    parser.add_argument("--allow-missing", action="store_true", help="Do not fail when a mapped vault variable is absent")
    parser.add_argument("--only", action="append", choices=sorted(SECRET_MAP), help="Sync only this Worker secret (repeatable)")
    args = parser.parse_args()

    ansible_dir = Path(args.ansible_dir).expanduser().resolve()
    hostvars = load_hostvars(ansible_dir, args.host)

    missing: list[str] = []
    synced: list[str] = []
    selected = set(args.only or SECRET_MAP)
    for worker_secret, vault_names in SECRET_MAP.items():
        if worker_secret not in selected:
            continue
        value = first_present(hostvars, vault_names, ansible_dir)
        if not value:
            if worker_secret not in OPTIONAL_SECRETS:
                missing.append(f"{worker_secret} ({' or '.join(vault_names)})")
            continue
        put_wrangler_secret(worker_secret, value)
        synced.append(worker_secret)

    for name in synced:
        print(f"synced {name}")
    if missing:
        print("missing: " + ", ".join(missing), file=sys.stderr)
        return 0 if args.allow_missing else 1
    return 0


def load_hostvars(ansible_dir: Path, host: str) -> dict[str, object]:
    with tempfile.NamedTemporaryFile(prefix="scribe-hostvars-", suffix=".json", delete=False) as tmp:
        tmp_path = Path(tmp.name)
    try:
        subprocess.run(
            [
                "ansible-inventory",
                "-i",
                "inventory/static.yml",
                "--host",
                host,
                "--output",
                str(tmp_path),
            ],
            cwd=ansible_dir,
            check=True,
        )
        return json.loads(tmp_path.read_text())
    finally:
        tmp_path.unlink(missing_ok=True)


def first_present(hostvars: dict[str, object], names: list[str], ansible_dir: Path) -> str | None:
    for name in names:
        value = hostvars.get(name)
        decoded = decode_hostvar(value, ansible_dir)
        if decoded:
            return decoded
    return None


def decode_hostvar(value: object, ansible_dir: Path) -> str | None:
    if value is None:
        return None
    if isinstance(value, dict) and isinstance(value.get("__ansible_vault"), str):
        return decrypt_inline_vault(value["__ansible_vault"], ansible_dir).strip()
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def decrypt_inline_vault(vault_text: str, ansible_dir: Path) -> str:
    with tempfile.NamedTemporaryFile(prefix="scribe-inline-vault-", delete=False) as tmp:
        tmp_path = Path(tmp.name)
        tmp.write(vault_text.encode("utf-8"))
        tmp.write(b"\n")
    try:
        result = subprocess.run(
            ["ansible-vault", "view", str(tmp_path)],
            cwd=ansible_dir,
            text=True,
            check=True,
            capture_output=True,
        )
        return result.stdout
    finally:
        tmp_path.unlink(missing_ok=True)


def put_wrangler_secret(name: str, value: str) -> None:
    env = os.environ.copy()
    env.setdefault("WRANGLER_SEND_METRICS", "false")
    subprocess.run(
        ["npx", "wrangler", "secret", "put", name],
        cwd=PROJECT_DIR,
        input=value,
        text=True,
        check=True,
        env=env,
    )


if __name__ == "__main__":
    raise SystemExit(main())
