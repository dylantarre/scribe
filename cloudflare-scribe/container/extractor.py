#!/usr/bin/env python3
"""Small HTTP service used by Cloudflare Containers to extract YouTube audio."""

from __future__ import annotations

from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import traceback
from urllib.parse import urlparse

import yt_dlp


PORT = int(os.getenv("PORT", "8080"))
MAX_RESPONSE_BYTES = int(os.getenv("MAX_RESPONSE_BYTES", str(70 * 1024 * 1024)))
AUDIO_FORMAT = os.getenv(
    "AUDIO_FORMAT",
    "bestaudio[abr<=96]/bestaudio[abr<=128]/worstaudio/bestaudio/best",
)
MP3_QUALITY = os.getenv("MP3_QUALITY", "96")
SEGMENT_AUDIO_FORMAT = os.getenv(
    "SEGMENT_AUDIO_FORMAT",
    "bestaudio[ext=m4a][abr<=96]/bestaudio[ext=m4a][abr<=128]/bestaudio[ext=m4a]/bestaudio[abr<=96]/bestaudio[abr<=128]/worstaudio/bestaudio/best",
)
STREAM_COPY_SEGMENTS = os.getenv("STREAM_COPY_SEGMENTS", "1") != "0"


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self) -> None:
        if urlparse(self.path).path == "/health":
            self._json({"ok": True})
            return
        self.send_error(404)

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        if path == "/probe":
            try:
                payload = self._read_json()
                video_url = str(payload.get("url") or "")
                if not video_url:
                    self._json({"error": "url is required"}, status=400)
                    return
                youtube_cookies = optional_cookie_text(payload.get("youtubeCookies"))
                with temporary_youtube_cookie_file(youtube_cookies) as cookie_file:
                    self._json(probe_video(video_url, cookie_file))
            except Exception as exc:  # pragma: no cover - diagnostic path in container
                traceback.print_exc()
                self._json({"error": str(exc)}, status=500)
            return

        if path == "/extract-segments":
            archive_path: Path | None = None
            try:
                payload = self._read_json()
                video_url = str(payload.get("url") or "")
                video_id = str(payload.get("videoId") or "video")
                segment_seconds = int(optional_float(payload.get("segmentSeconds")) or 60)
                if not video_url:
                    self._json({"error": "url is required"}, status=400)
                    return
                if segment_seconds < 10:
                    self._json({"error": "segmentSeconds must be at least 10"}, status=400)
                    return

                youtube_cookies = optional_cookie_text(payload.get("youtubeCookies"))
                with temporary_youtube_cookie_file(youtube_cookies) as cookie_file:
                    archive_path = extract_audio_segments_archive(video_url, video_id, segment_seconds, cookie_file)
                size = archive_path.stat().st_size
                if size > MAX_RESPONSE_BYTES:
                    self._json(
                        {"error": f"segment archive exceeds MAX_RESPONSE_BYTES ({size})"},
                        status=413,
                    )
                    return

                self.send_response(200)
                self.send_header("Content-Type", "application/x-tar")
                self.send_header("Content-Length", str(size))
                self.end_headers()
                with archive_path.open("rb") as fh:
                    shutil.copyfileobj(fh, self.wfile)
            except Exception as exc:  # pragma: no cover - diagnostic path in container
                traceback.print_exc()
                self._json({"error": str(exc)}, status=500)
            finally:
                if archive_path:
                    shutil.rmtree(archive_path.parent, ignore_errors=True)
            return

        if path != "/extract":
            self.send_error(404)
            return

        audio_path: Path | None = None
        try:
            payload = self._read_json()
            video_url = str(payload.get("url") or "")
            video_id = str(payload.get("videoId") or "video")
            start = optional_float(payload.get("start"))
            end = optional_float(payload.get("end"))
            youtube_cookies = optional_cookie_text(payload.get("youtubeCookies"))
            if not video_url:
                self._json({"error": "url is required"}, status=400)
                return
            if (start is None) != (end is None) or (start is not None and end is not None and end <= start):
                self._json({"error": "start and end must be a valid time range"}, status=400)
                return

            with temporary_youtube_cookie_file(youtube_cookies) as cookie_file:
                audio_path = extract_audio(video_url, video_id, start=start, end=end, cookie_file=cookie_file)
            size = audio_path.stat().st_size
            if size > MAX_RESPONSE_BYTES:
                self._json(
                    {"error": f"audio exceeds MAX_RESPONSE_BYTES ({size})"},
                    status=413,
                )
                return

            self.send_response(200)
            self.send_header("Content-Type", audio_content_type(audio_path))
            self.send_header("Content-Length", str(size))
            self.send_header("X-Audio-Bytes", str(size))
            self.send_header("X-Audio-Format", audio_format(audio_path))
            self.end_headers()
            with audio_path.open("rb") as fh:
                shutil.copyfileobj(fh, self.wfile)
        except Exception as exc:  # pragma: no cover - diagnostic path in container
            traceback.print_exc()
            self._json({"error": str(exc)}, status=500)
        finally:
            if audio_path:
                shutil.rmtree(audio_path.parent, ignore_errors=True)

    def log_message(self, fmt: str, *args: object) -> None:
        print(f"{self.address_string()} - {fmt % args}")

    def _read_json(self) -> dict[str, object]:
        length = int(self.headers.get("content-length", "0"))
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8")) if raw else {}

    def _json(self, payload: dict[str, object], status: int = 200) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def optional_float(value: object) -> float | None:
    if value is None or value == "":
        return None
    parsed = float(value)
    if parsed < 0:
        raise ValueError("time values must be non-negative")
    return parsed


def optional_cookie_text(value: object) -> str | None:
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise ValueError("youtubeCookies must be a string")
    if len(value.encode("utf-8")) > 5 * 1024 * 1024:
        raise ValueError("youtubeCookies exceeds the 5 MiB limit")
    return value.strip() or None


@contextmanager
def temporary_youtube_cookie_file(cookies: str | None):
    if not cookies:
        yield None
        return

    fd, raw_path = tempfile.mkstemp(prefix="scribe-youtube-cookies-", suffix=".txt")
    path = Path(raw_path)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(cookies)
            if not cookies.endswith("\n"):
                fh.write("\n")
        yield path
    finally:
        path.unlink(missing_ok=True)


def safe_filename(value: str) -> str:
    return "".join(ch for ch in value if ch.isalnum() or ch in "-_") or "video"


def probe_video(video_url: str, cookie_file: Path | None = None) -> dict[str, object]:
    opts = {
        "quiet": True,
        "noprogress": True,
        "noplaylist": True,
        "socket_timeout": 30,
        "retries": 2,
        "extractor_retries": 2,
        "skip_download": True,
    }
    if cookie_file:
        opts["cookiefile"] = str(cookie_file)

    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(video_url, download=False)

    return {
        "id": info.get("id"),
        "title": info.get("title"),
        "duration": info.get("duration"),
        "live_status": info.get("live_status"),
    }


def selected_audio_stream(video_url: str, cookie_file: Path | None = None) -> dict[str, object]:
    opts = {
        "format": SEGMENT_AUDIO_FORMAT,
        "quiet": True,
        "noprogress": True,
        "noplaylist": True,
        "socket_timeout": 30,
        "retries": 2,
        "extractor_retries": 2,
        "skip_download": True,
    }
    if cookie_file:
        opts["cookiefile"] = str(cookie_file)

    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(video_url, download=False)

    stream_url = info.get("url")
    if not stream_url:
        raise RuntimeError("yt-dlp did not return a direct audio stream URL")
    return info


def download_segment_source(video_url: str, video_id: str, cookie_file: Path | None = None) -> tuple[Path, dict[str, object]]:
    temp_dir = Path(tempfile.mkdtemp(prefix="scribe-audio-source-"))
    output_base = temp_dir / f"{safe_filename(video_id)}.source"
    opts = {
        "format": SEGMENT_AUDIO_FORMAT,
        "outtmpl": str(output_base) + ".%(ext)s",
        "quiet": True,
        "noprogress": True,
        "noplaylist": True,
        "socket_timeout": 30,
        "retries": 2,
        "fragment_retries": 2,
        "extractor_retries": 2,
        "concurrent_fragment_downloads": 4,
    }
    if cookie_file:
        opts["cookiefile"] = str(cookie_file)

    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(video_url, download=True)

    candidates = sorted(temp_dir.glob(f"{safe_filename(video_id)}.source.*"))
    if not candidates:
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise FileNotFoundError(f"yt-dlp did not create source audio for {video_id}")
    return candidates[0], info


def extract_audio_segments_archive(
    video_url: str,
    video_id: str,
    segment_seconds: int,
    cookie_file: Path | None = None,
) -> Path:
    source_path, info = download_segment_source(video_url, video_id, cookie_file)
    work_dir = source_path.parent
    segments = split_source_audio(source_path, segment_seconds)
    if not segments:
        raise FileNotFoundError(f"ffmpeg did not create audio segments for {video_id}")

    duration = optional_float(info.get("duration")) or segment_seconds * len(segments)
    manifest_segments: list[dict[str, object]] = []
    for index, segment in enumerate(segments):
        start = index * segment_seconds
        end = min(duration, start + segment_seconds)
        manifest_segments.append(
            {
                "index": index,
                "filename": segment.name,
                "bytes": segment.stat().st_size,
                "contentType": audio_content_type(segment),
                "format": audio_format(segment),
                "startSeconds": start,
                "endSeconds": end,
            }
        )

    manifest = {
        "videoId": video_id,
        "durationSeconds": duration,
        "segmentSeconds": segment_seconds,
        "segments": manifest_segments,
    }
    archive_path = work_dir / f"{safe_filename(video_id)}.segments.tar"
    with tarfile.open(archive_path, "w") as archive:
        manifest_bytes = json.dumps(manifest, indent=2).encode("utf-8")
        manifest_info = tarfile.TarInfo("manifest.json")
        manifest_info.size = len(manifest_bytes)
        archive.addfile(manifest_info, io.BytesIO(manifest_bytes))
        for segment in segments:
            archive.add(segment, arcname=segment.name)
    return archive_path


def split_source_audio(source_path: Path, segment_seconds: int) -> list[Path]:
    fmt = audio_format(source_path)
    output_format = fmt if fmt in {"m4a", "mp3"} else "mp3"
    pattern = source_path.parent / f"segment-%03d.{output_format}"
    command = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(source_path),
        "-vn",
        "-map",
        "0:a:0",
    ]
    if output_format == fmt:
        command.extend(["-c", "copy"])
    else:
        command.extend(["-acodec", "libmp3lame", "-b:a", f"{MP3_QUALITY}k"])
    command.extend([
        "-f",
        "segment",
        "-segment_time",
        str(segment_seconds),
        "-reset_timestamps",
        "1",
        str(pattern),
    ])
    subprocess.run(command, check=True, timeout=20 * 60)
    return sorted(source_path.parent.glob(f"segment-*.{output_format}"))


def extract_audio(
    video_url: str,
    video_id: str,
    start: float | None = None,
    end: float | None = None,
    cookie_file: Path | None = None,
) -> Path:
    if start is not None and end is not None and STREAM_COPY_SEGMENTS:
        stream = selected_audio_stream(video_url, cookie_file)
        ext = str(stream.get("ext") or "").lower()
        if ext in {"m4a", "mp4"}:
            return extract_m4a_segment(stream["url"], video_id, start, end)

    temp_dir = Path(tempfile.mkdtemp(prefix="scribe-audio-"))
    suffix = f"-{int(start):06d}-{int(end):06d}" if start is not None and end is not None else ""
    output_base = temp_dir / f"{safe_filename(video_id)}{suffix}"
    target = output_base.with_suffix(".mp3")

    opts = {
        "format": AUDIO_FORMAT,
        "outtmpl": str(output_base),
        "quiet": True,
        "noprogress": True,
        "noplaylist": True,
        "socket_timeout": 30,
        "retries": 2,
        "fragment_retries": 2,
        "extractor_retries": 2,
        "concurrent_fragment_downloads": 4,
        "postprocessors": [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "mp3",
                "preferredquality": MP3_QUALITY,
            }
        ],
    }
    if cookie_file:
        opts["cookiefile"] = str(cookie_file)
    if start is not None and end is not None:
        opts["download_ranges"] = lambda _info, _ydl: [
            {
                "start_time": start,
                "end_time": end,
                "title": f"{safe_filename(video_id)}-{int(start):06d}-{int(end):06d}",
                "index": 1,
            }
        ]
        opts["force_keyframes_at_cuts"] = True

    with yt_dlp.YoutubeDL(opts) as ydl:
        ydl.download([video_url])

    if target.exists():
        return target

    candidates = sorted(temp_dir.glob(f"{video_id}.*"))
    if not candidates:
        raise FileNotFoundError(f"yt-dlp did not create audio for {video_id}")
    return candidates[0]


def extract_m4a_segment(stream_url: str, video_id: str, start: float, end: float) -> Path:
    temp_dir = Path(tempfile.mkdtemp(prefix="scribe-audio-"))
    target = temp_dir / f"{safe_filename(video_id)}-{int(start):06d}-{int(end):06d}.m4a"
    duration = max(0.1, end - start)
    command = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-ss",
        str(start),
        "-i",
        str(stream_url),
        "-t",
        str(duration),
        "-vn",
        "-map",
        "0:a:0",
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        str(target),
    ]
    subprocess.run(command, check=True, timeout=max(120, int(duration / 2) + 60))
    if not target.exists():
        raise FileNotFoundError(f"ffmpeg did not create segment for {video_id}")
    return target


def audio_format(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix in {".m4a", ".mp4"}:
        return "m4a"
    return "mp3"


def audio_content_type(path: Path) -> str:
    if audio_format(path) == "m4a":
        return "audio/mp4"
    return "audio/mpeg"


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"media extractor listening on :{PORT}")
    server.serve_forever()
