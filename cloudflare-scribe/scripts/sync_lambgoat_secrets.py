#!/usr/bin/env python3
"""Sync secrets for the isolated lambgoat-facebook-video Worker without printing values."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile


PROJECT_DIR = Path(__file__).resolve().parents[1]
DEFAULT_ANSIBLE_DIR = Path(__file__).resolve().parents[3] / "ansible"
DEFAULT_STATSCODE_ENV = Path(__file__).resolve().parents[3] / "statscode" / ".env"


def parse_dotenv(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        values[key.strip()] = val.strip().strip("\"'")
    return values


def load_ansible_secret(ansible_dir: Path, host: str, key: str) -> str | None:
    with tempfile.NamedTemporaryFile(prefix="lg-fbv-hv-", suffix=".json", delete=False) as tmp:
        tmp_path = Path(tmp.name)
    try:
        subprocess.run(
            ["ansible-inventory", "-i", "inventory/static.yml", "--host", host, "--output", str(tmp_path)],
            cwd=ansible_dir,
            check=True,
            capture_output=True,
        )
        hv = json.loads(tmp_path.read_text())
    finally:
        tmp_path.unlink(missing_ok=True)

    value = hv.get(key)
    if isinstance(value, dict) and isinstance(value.get("__ansible_vault"), str):
        with tempfile.NamedTemporaryFile(prefix="lg-fbv-v-", delete=False) as tmp:
            tmp_path = Path(tmp.name)
            tmp.write((value["__ansible_vault"] + "\n").encode("utf-8"))
        try:
            res = subprocess.run(
                ["ansible-vault", "view", str(tmp_path)],
                cwd=ansible_dir,
                text=True,
                check=True,
                capture_output=True,
            )
            return res.stdout.strip() or None
        finally:
            tmp_path.unlink(missing_ok=True)
    return str(value).strip() if value else None


def put_secret(name: str, value: str, config: str) -> None:
    env = os.environ.copy()
    env.setdefault("WRANGLER_SEND_METRICS", "false")
    subprocess.run(
        ["npx", "wrangler", "secret", "put", name, "-c", config],
        cwd=PROJECT_DIR,
        input=value,
        text=True,
        check=True,
        env=env,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", default="wrangler.lambgoat.toml")
    parser.add_argument("--ansible-dir", default=str(DEFAULT_ANSIBLE_DIR))
    parser.add_argument("--statscode-env", default=str(DEFAULT_STATSCODE_ENV))
    parser.add_argument("--host", default="docker-port-vm")
    parser.add_argument("--generate-automation-secret", action="store_true")
    args = parser.parse_args()

    ansible_dir = Path(args.ansible_dir).expanduser().resolve()
    dotenv = parse_dotenv(Path(args.statscode_env).expanduser().resolve())

    secrets_to_sync: dict[str, str] = {}

    fb_token = os.environ.get("LAMBGOAT_FACEBOOK_PAGE_ACCESS_TOKEN") or dotenv.get("FB_LAMBGOAT_ACCESS_TOKEN")
    if fb_token:
        secrets_to_sync["FACEBOOK_PAGE_ACCESS_TOKEN"] = fb_token
    else:
        print("missing FACEBOOK_PAGE_ACCESS_TOKEN (check statscode/.env FB_LAMBGOAT_ACCESS_TOKEN)", file=sys.stderr)
        return 1

    yt_cookies_b64 = load_ansible_secret(ansible_dir, args.host, "vault_scribe_youtube_cookies_base64")
    if yt_cookies_b64:
        secrets_to_sync["YOUTUBE_COOKIES_BASE64"] = yt_cookies_b64

    auto_secret = os.environ.get("LAMBGOAT_VIDEO_AUTOMATION_SECRET") or load_ansible_secret(
        ansible_dir, args.host, "vault_scribe_automation_secret"
    )
    if not auto_secret and args.generate_automation_secret:
        auto_secret = secrets.token_urlsafe(32)
    if auto_secret:
        secrets_to_sync["AUTOMATION_SECRET"] = auto_secret

    if os.environ.get("DISCORD_PROXY_TOKEN"):
        secrets_to_sync["DISCORD_PROXY_TOKEN"] = os.environ["DISCORD_PROXY_TOKEN"]
    if os.environ.get("DISCORD_BOT_TOKEN"):
        secrets_to_sync["DISCORD_BOT_TOKEN"] = os.environ["DISCORD_BOT_TOKEN"]

    for name, value in secrets_to_sync.items():
        put_secret(name, value, args.config)
        print(f"synced {name}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
