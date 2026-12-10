#!/usr/bin/env python3
"""Validate, vault, deploy, and remotely verify a YouTube-only cookie export."""

from __future__ import annotations

import argparse
import base64
from collections import Counter
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from sync_wrangler_secrets import first_present, load_hostvars


DEFAULT_ANSIBLE_DIR = Path(__file__).resolve().parents[3] / "ansible"
PROJECT_DIR = Path(__file__).resolve().parents[1]
DEFAULT_VAULT_FILE = Path("inventory/group_vars/all/scribe_youtube_cookies.yml")
DEFAULT_CHECK_URL = "https://www.youtube.com/watch?v=YGtUXv3VH-U"
WORKER_URL = "https://scribe-automation.dylan-fef.workers.dev"
MANAGED_FILE_MARKER = "# Managed by cloudflare-scribe/scripts/refresh_youtube_cookies.py.\n"
MAX_COOKIE_BYTES = 5 * 1024 * 1024


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cookie_file", type=Path, help="Netscape-format export containing youtube.com cookies")
    parser.add_argument("--ansible-dir", type=Path, default=DEFAULT_ANSIBLE_DIR)
    parser.add_argument("--host", default="docker-port-vm", help="Ansible host used to resolve the automation secret")
    parser.add_argument("--check-url", default=DEFAULT_CHECK_URL, help="Public YouTube URL used for validation")
    parser.add_argument("--vault-file", type=Path, default=DEFAULT_VAULT_FILE)
    parser.add_argument("--yt-dlp", type=Path, help="Explicit path to a working yt-dlp executable")
    parser.add_argument("--skip-cloudflare", action="store_true", help="Only validate and persist the encrypted vault value")
    parser.add_argument("--skip-recovery", action="store_true", help="Do not wake paused YouTube-auth jobs after verification")
    args = parser.parse_args()

    ansible_dir = args.ansible_dir.expanduser().resolve()
    source = args.cookie_file.expanduser().resolve()
    if not source.is_file():
        raise SystemExit(f"cookie export does not exist: {source}")
    yt_dlp = resolve_yt_dlp(args.yt_dlp)
    js_runtime_args = resolve_js_runtime_args()
    if not shutil.which("ansible-vault"):
        raise SystemExit("ansible-vault is required to persist the encrypted cookie")

    old_umask = os.umask(0o077)
    try:
        with tempfile.TemporaryDirectory(prefix="scribe-youtube-cookie-") as tmp:
            cookie_path = Path(tmp) / "youtube-cookies.txt"
            kept, dropped = write_youtube_only_cookie_file(source, cookie_path)
            validate_cookie_file_with_ytdlp(cookie_path, args.check_url, yt_dlp, js_runtime_args)
            encoded = base64.b64encode(cookie_path.read_bytes()).decode("ascii")
            vault_path = resolve_vault_path(ansible_dir, args.vault_file)
            write_encrypted_vault_var(ansible_dir, vault_path, encoded)
            print(f"validated {kept} YouTube cookie entries; discarded {dropped} unrelated entries")
            print(f"updated encrypted Ansible vault value at {vault_path}")

            if args.skip_cloudflare:
                return 0

            put_cloudflare_secret(encoded)
            print("installed YOUTUBE_COOKIES_BASE64 in Cloudflare")

            automation_secret = load_automation_secret(ansible_dir, args.host)
            check = post_worker_json("/youtube-auth-check", automation_secret, {"url": args.check_url}, timeout=120)
            if not check.get("ok"):
                raise SystemExit(f"Cloudflare container rejected the YouTube cookie: {safe_worker_error(check)}")
            print(f"Cloudflare container check passed for video {check.get('videoId')}")

            if not args.skip_recovery:
                recovery = post_worker_json("/recover-failed", automation_secret, {}, timeout=120)
                reasons = Counter(
                    str(item.get("reason", "unknown"))
                    for item in recovery.get("skipped", [])
                    if isinstance(item, dict)
                )
                reason_summary = ", ".join(f"{name}={count}" for name, count in sorted(reasons.items())) or "none"
                print(f"recovery pass: retried={len(recovery.get('retried', []))}, skipped={reason_summary}")
    finally:
        os.umask(old_umask)
    return 0


def write_youtube_only_cookie_file(source: Path, destination: Path) -> tuple[int, int]:
    try:
        text = source.read_text(encoding="utf-8-sig")
    except UnicodeDecodeError as exc:
        raise SystemExit("cookie export must be UTF-8 Netscape text") from exc
    first_line = text.splitlines()[0].strip() if text.splitlines() else ""
    if first_line not in {"# HTTP Cookie File", "# Netscape HTTP Cookie File"}:
        raise SystemExit("cookie export is not in Netscape format")

    output = ["# Netscape HTTP Cookie File", "# YouTube-only copy generated for Scribe; do not edit."]
    kept = 0
    dropped = 0
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        parse_line = line[len("#HttpOnly_"):] if line.startswith("#HttpOnly_") else line
        if parse_line.startswith("#"):
            continue
        fields = parse_line.split("\t")
        if len(fields) != 7:
            raise SystemExit("cookie export contains a malformed Netscape entry")
        domain = fields[0].lstrip(".").lower()
        if domain == "youtube.com" or domain.endswith(".youtube.com"):
            output.append(line)
            kept += 1
        else:
            dropped += 1
    if not kept:
        raise SystemExit("cookie export contains no youtube.com entries")

    filtered = "\n".join(output) + "\n"
    if len(filtered.encode("utf-8")) > MAX_COOKIE_BYTES:
        raise SystemExit("filtered YouTube cookie export exceeds the extractor's 5 MiB request limit")
    destination.write_text(filtered, encoding="utf-8")
    destination.chmod(0o600)
    return kept, dropped


def resolve_yt_dlp(explicit: Path | None) -> Path:
    candidates = [
        explicit.expanduser() if explicit else None,
        Path(shutil.which("yt-dlp")) if shutil.which("yt-dlp") else None,
        Path.home() / ".local/bin/yt-dlp",
        Path("/opt/homebrew/bin/yt-dlp"),
    ]
    seen: set[Path] = set()
    for candidate in candidates:
        if not candidate or candidate in seen or not candidate.is_file():
            continue
        seen.add(candidate)
        try:
            probe = subprocess.run(
                [str(candidate), "--version"],
                text=True,
                capture_output=True,
                timeout=15,
            )
        except (OSError, subprocess.TimeoutExpired):
            continue
        if probe.returncode == 0:
            return candidate
    raise SystemExit("no working yt-dlp executable found; install it with `uv tool install yt-dlp`")


def resolve_js_runtime_args() -> list[str]:
    deno = shutil.which("deno")
    if deno:
        return ["--js-runtimes", f"deno:{deno}"]
    node = shutil.which("node")
    if node:
        return ["--js-runtimes", f"node:{node}"]
    raise SystemExit("YouTube validation requires Deno >= 2.3 or Node >= 22 for yt-dlp EJS challenge solving")


def validate_cookie_file_with_ytdlp(
    cookie_path: Path,
    check_url: str,
    yt_dlp: Path,
    js_runtime_args: list[str],
) -> None:
    try:
        result = subprocess.run(
            [
                str(yt_dlp),
                "--ignore-config",
                "--no-cache-dir",
                *js_runtime_args,
                "--cookies",
                str(cookie_path),
                "--simulate",
                "--no-playlist",
                "--quiet",
                "--print",
                "id",
                check_url,
            ],
            cwd=PROJECT_DIR,
            text=True,
            capture_output=True,
        )
    except OSError as exc:
        raise SystemExit(f"could not execute yt-dlp at {yt_dlp}") from exc
    if result.returncode != 0 or not result.stdout.strip():
        raise SystemExit(f"yt-dlp could not validate the cookie export (exit {result.returncode})")


def resolve_vault_path(ansible_dir: Path, value: Path) -> Path:
    path = value.expanduser()
    return path.resolve() if path.is_absolute() else (ansible_dir / path).resolve()


def write_encrypted_vault_var(ansible_dir: Path, destination: Path, encoded: str) -> None:
    if destination.exists() and not destination.read_text(encoding="utf-8").startswith(MANAGED_FILE_MARKER):
        raise SystemExit(f"refusing to overwrite unmanaged vault vars file: {destination}")
    encrypted = subprocess.run(
        ["ansible-vault", "encrypt_string", "--stdin-name", "vault_scribe_youtube_cookies_base64"],
        cwd=ansible_dir,
        input=encoded + "\n",
        text=True,
        capture_output=True,
        check=True,
    ).stdout
    if encoded in encrypted:
        raise SystemExit("ansible-vault unexpectedly returned plaintext")

    destination.parent.mkdir(parents=True, exist_ok=True)
    refreshed = datetime.now(timezone.utc).isoformat(timespec="seconds")
    content = MANAGED_FILE_MARKER + encrypted.rstrip() + f"\nscribe_youtube_cookies_refreshed_at: {refreshed}\n"
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=destination.parent, prefix=f".{destination.name}.", delete=False) as tmp:
        tmp.write(content)
        tmp_path = Path(tmp.name)
    tmp_path.chmod(0o600)
    os.replace(tmp_path, destination)


def put_cloudflare_secret(encoded: str) -> None:
    env = os.environ.copy()
    env.setdefault("WRANGLER_SEND_METRICS", "false")
    result = subprocess.run(
        ["npx", "wrangler", "secret", "put", "YOUTUBE_COOKIES_BASE64"],
        cwd=PROJECT_DIR,
        input=encoded,
        text=True,
        capture_output=True,
        env=env,
    )
    if result.returncode != 0:
        raise SystemExit(f"wrangler could not install YOUTUBE_COOKIES_BASE64 (exit {result.returncode})")


def load_automation_secret(ansible_dir: Path, host: str) -> str:
    hostvars = load_hostvars(ansible_dir, host)
    secret = first_present(hostvars, ["vault_scribe_automation_secret"], ansible_dir)
    if not secret:
        raise SystemExit("vault_scribe_automation_secret is missing")
    return secret


def post_worker_json(path: str, secret: str, payload: dict[str, object], timeout: int) -> dict[str, object]:
    retry_delays = (2, 4, 8, 16)
    for attempt in range(len(retry_delays) + 1):
        request = Request(
            WORKER_URL + path,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {secret}",
                "Content-Type": "application/json",
                "User-Agent": "scribe-cookie-refresh/1.0",
            },
            method="POST",
        )
        try:
            with urlopen(request, timeout=timeout) as response:
                return json.loads(response.read().decode("utf-8"))
        except HTTPError as exc:
            try:
                body = json.loads(exc.read().decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                body = {"error": f"HTTP {exc.code}"}
            retryable = exc.code in {403, 408, 425, 429, 500, 502, 503, 504}
            if retryable and attempt < len(retry_delays):
                time.sleep(retry_delays[attempt])
                continue
            raise SystemExit(f"Worker request {path} failed: {safe_worker_error(body)}") from exc
        except URLError as exc:
            if attempt < len(retry_delays):
                time.sleep(retry_delays[attempt])
                continue
            raise SystemExit(f"Worker request {path} failed: {exc.reason}") from exc

    raise AssertionError("unreachable")


def safe_worker_error(payload: object) -> str:
    if isinstance(payload, dict):
        return str(payload.get("error") or payload.get("message") or "unknown error")[:500]
    return "unknown error"


if __name__ == "__main__":
    raise SystemExit(main())
