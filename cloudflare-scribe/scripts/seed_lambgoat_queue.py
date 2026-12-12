#!/usr/bin/env python3
"""Seed the screened 30-video Lambgoat test queue into lambgoat-facebook-video (HTTP or D1 SQL)."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys
import urllib.request


PROJECT_DIR = Path(__file__).resolve().parents[1]
DEFAULT_MANIFEST = PROJECT_DIR / "catalogs" / "lambgoat_30_video_test.json"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", default=str(DEFAULT_MANIFEST))
    parser.add_argument("--worker-url", default="https://lambgoat-facebook-video.dylan-fef.workers.dev")
    parser.add_argument("--start-date-et", help="YYYY-MM-DD in America/New_York (defaults to tomorrow ET)")
    parser.add_argument("--replace-queued", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    items = manifest["selected_30"]

    payload: dict[str, object] = {
        "items": items,
        "replaceQueued": args.replace_queued,
    }
    if args.start_date_et:
        payload["startDateEt"] = args.start_date_et

    if args.dry_run:
        print(f"Dry run: {len(items)} screened videos ready from {args.manifest}")
        for item in items:
            mins = int(item["durationSeconds"]) // 60
            secs = int(item["durationSeconds"]) % 60
            print(f"  #{item['queueOrder']:02d} [{item['category']:16s}] {mins:3d}:{secs:02d} | {item['videoId']} | {item['title']}")
        return 0

    secret = os.environ.get("LAMBGOAT_VIDEO_AUTOMATION_SECRET") or os.environ.get("AUTOMATION_SECRET")
    if not secret:
        print("Set LAMBGOAT_VIDEO_AUTOMATION_SECRET (or AUTOMATION_SECRET) before seeding.", file=sys.stderr)
        return 1

    req = urllib.request.Request(
        f"{args.worker_url.rstrip('/')}/queue/seed",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {secret}",
            "Content-Type": "application/json",
            "User-Agent": "LambgoatFacebookVideo/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        print(resp.read().decode("utf-8"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
