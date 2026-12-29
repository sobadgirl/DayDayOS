"""Pure-Python multimodal chunking for ``vectors.sqlite`` (text cards, paragraphs, images, PDF pages, audio/video).

Follows ``docs/proposals/project-search-and-semantic-retrieval.md`` section 4:
- Text (``.md``/``.markdown``/``.txt``/``.docx``/``.pptx``): descriptive frontmatter card + heading-bounded ~300-char chunks.
- Images: single image chunk (optional resize if huge).
- PDF: per-page JPEG rendered via ``pdftoppm``.
- Video: 30s windows, 1 frame every 5s (max 6) + 16kHz mono wav (when audio stream exists).
- Audio: 30s 16kHz mono wav chunks.
"""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator, Optional

from . import file_index, frontmatter

TEXT_SUFFIXES = frozenset({".md", ".markdown", ".txt", ".docx", ".pptx"})
IMAGE_SUFFIXES = frozenset({".png", ".jpg", ".jpeg", ".webp", ".bmp"})
PDF_SUFFIXES = frozenset({".pdf"})
AUDIO_SUFFIXES = frozenset({".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg"})
VIDEO_SUFFIXES = frozenset({".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v"})

VECTOR_SUFFIXES = TEXT_SUFFIXES | IMAGE_SUFFIXES | PDF_SUFFIXES | AUDIO_SUFFIXES | VIDEO_SUFFIXES

_HEADING_RE = re.compile(r"^#{1,6}\s+.*$", re.MULTILINE)
_PARA_SPLIT_RE = re.compile(r"\n\s*\n+")
_URL_ONLY_RE = re.compile(r"^https?://\S+$")
_SKIP_CARD_KEYS = frozenset({
    "_id", "id", "uuid", "created", "updated", "date", "mtime", "ctime",
    "url", "link", "href", "src", "source", "path", "file", "cover", "image", "video", "audio",
    "likes", "comments", "shares", "views", "followers", "score", "rating", "count",
    "点赞", "评论", "收藏", "转发", "播放", "粉丝", "日期", "时间", "创建时间", "更新时间", "封面", "链接", "视频", "音频", "图片",
})
_NUMERIC_STR_RE = re.compile(r"^[+-]?\d+(?:[.,]\d+)?%?$")

CHUNK_TARGET_CHARS = 600
CHUNK_MAX_CHARS = 900
CHUNK_OVERLAP_CHARS = 90  # 15% overlap within the same heading section
MAX_TEXT_CHUNKS = 200
MAX_PDF_PAGES = 80
WINDOW_SEC = 30
FRAME_INTERVAL_SEC = 5
MAX_VIDEO_SECONDS = 3600  # 1 hour = 120 chunks per file cap
MAX_IMAGE_SIDE = 1280


@dataclass(frozen=True)
class ChunkSpec:
    loc: str
    kind: str  # 'text' | 'image' | 'pdf' | 'video' | 'audio'
    chunk_sha256: str
    text: Optional[str] = None
    snippet: str = ""
    start_sec: Optional[float] = None
    end_sec: Optional[float] = None
    page: Optional[int] = None


def vector_kind_for(path_or_name: str) -> Optional[str]:
    suffix = Path(path_or_name).suffix.lower()
    if suffix in TEXT_SUFFIXES:
        return "text"
    if suffix in IMAGE_SUFFIXES:
        return "image"
    if suffix in PDF_SUFFIXES:
        return "pdf"
    if suffix in AUDIO_SUFFIXES:
        return "audio"
    if suffix in VIDEO_SUFFIXES:
        return "video"
    return None


def kind_priority(kind: str) -> int:
    return {"text": 0, "image": 1, "pdf": 2, "audio": 3, "video": 4}.get(kind, 9)


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8", errors="ignore")).hexdigest()


def _card_value_text(value: object) -> str:
    if isinstance(value, str):
        cleaned = value.strip()
        if not cleaned or _URL_ONLY_RE.match(cleaned) or _NUMERIC_STR_RE.match(cleaned):
            return ""
        return cleaned[:200]
    if isinstance(value, list):
        items = [_card_value_text(item) for item in value[:8]]
        return "、".join(item for item in items if item)
    return ""


def _build_md_card(title: str, raw_text: str) -> Optional[ChunkSpec]:
    fields: list[str] = []
    try:
        data = frontmatter.properties(raw_text)
    except Exception:  # noqa: BLE001
        data = {}
    if isinstance(data, dict):
        for key, val in data.items():
            if not isinstance(key, str) or key.lower() in _SKIP_CARD_KEYS:
                continue
            rendered = _card_value_text(val)
            if rendered:
                fields.append(f"{key}: {rendered}")
    if not fields:
        # Take first non-empty heading or opening sentence if no descriptive frontmatter exists.
        split = frontmatter.split(raw_text)
        body = (raw_text[split.end:] if split else raw_text).strip()
        if not body:
            return None
        first_line = next((ln.strip("# ").strip() for ln in body.splitlines() if ln.strip()), "")
        if not first_line:
            return None
        card_body = first_line[:240]
    else:
        card_body = "；".join(fields)[:420]
    embed_text = f"title: {title} | text: {card_body}"
    return ChunkSpec(
        loc="card",
        kind="text",
        chunk_sha256=_sha256_text(f"card\0{embed_text}"),
        text=embed_text,
        snippet=card_body[:200],
    )


def _split_section(section: str) -> list[str]:
    text = section.strip()
    if not text:
        return []
    out: list[str] = []
    buf: list[str] = []
    size = 0
    step = max(1, CHUNK_TARGET_CHARS - CHUNK_OVERLAP_CHARS)

    def _emit(piece: str, *, already_overlapped: bool = False) -> None:
        cleaned = piece.strip()
        if not cleaned:
            return
        if out and CHUNK_OVERLAP_CHARS > 0 and not already_overlapped:
            tail = out[-1][-CHUNK_OVERLAP_CHARS:].lstrip()
            if tail and not cleaned.startswith(tail):
                cleaned = f"{tail}\n{cleaned}"
        out.append(cleaned)

    for para in _PARA_SPLIT_RE.split(text):
        p = para.strip()
        if not p:
            continue
        if len(p) > CHUNK_MAX_CHARS:
            if buf:
                _emit("\n\n".join(buf))
                buf, size = [], 0
            for idx, start in enumerate(range(0, len(p), step)):
                part = p[start:start + CHUNK_TARGET_CHARS].strip()
                if not part:
                    continue
                _emit(part, already_overlapped=(idx > 0))
                if start + CHUNK_TARGET_CHARS >= len(p):
                    break
            continue
        if buf and size + len(p) + 2 > CHUNK_MAX_CHARS:
            _emit("\n\n".join(buf))
            buf, size = [], 0
        buf.append(p)
        size += len(p) + (2 if len(buf) > 1 else 0)
        if size >= CHUNK_TARGET_CHARS:
            _emit("\n\n".join(buf))
            buf, size = [], 0
    if buf:
        _emit("\n\n".join(buf))
    return out


def chunk_text_file(path: Path, size: int) -> list[ChunkSpec]:
    """Return descriptive card + heading-bounded ~600-char chunks (90-char / 15% intra-section overlap)."""
    raw, ok = file_index.extract_text(path, size)
    if not ok or not raw or not raw.strip():
        return []
    title = path.stem
    suffix = path.suffix.lower()
    chunks: list[ChunkSpec] = []
    body = raw
    if suffix in (".md", ".markdown"):
        card = _build_md_card(title, raw)
        if card is not None:
            chunks.append(card)
        split = frontmatter.split(raw)
        body = raw[split.end:] if split else raw

    # Split along Markdown headings so sections stay semantically coherent.
    boundaries = [m.start() for m in _HEADING_RE.finditer(body)] if suffix in (".md", ".markdown") else []
    sections: list[str] = []
    if not boundaries:
        sections = [body]
    else:
        if boundaries[0] > 0:
            sections.append(body[:boundaries[0]])
        for i, start in enumerate(boundaries):
            end = boundaries[i + 1] if i + 1 < len(boundaries) else len(body)
            sections.append(body[start:end])

    idx = 0
    for section in sections:
        for piece in _split_section(section):
            if len(piece) < 8 and idx > 0:
                continue
            embed_text = f"title: {title} | text: {piece}"
            idx += 1
            chunks.append(
                ChunkSpec(
                    loc=f"p{idx}",
                    kind="text",
                    chunk_sha256=_sha256_text(f"text\0{embed_text}"),
                    text=embed_text,
                    snippet=piece.replace("\n", " ")[:200],
                )
            )
            if idx >= MAX_TEXT_CHUNKS:
                return chunks
    return chunks


def pdf_page_count(path: Path, pdfinfo_bin: Optional[str]) -> int:
    if not pdfinfo_bin:
        return 0
    try:
        res = subprocess.run(
            [pdfinfo_bin, str(path)],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=15,
            check=False,
        )
        if res.returncode != 0:
            return 0
        for line in res.stdout.decode("utf-8", errors="ignore").splitlines():
            if line.lower().startswith("pages:"):
                return max(0, int(line.split(":", 1)[1].strip()))
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return 0
    return 0


def render_pdf_page(path: Path, page: int, out_dir: Path, pdftoppm_bin: str) -> Optional[Path]:
    prefix = out_dir / f"p{page}"
    try:
        res = subprocess.run(
            [pdftoppm_bin, "-jpeg", "-r", "110", "-jpegopt", "quality=82", "-f", str(page), "-l", str(page), str(path), str(prefix)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=30,
            check=False,
        )
        if res.returncode != 0:
            return None
        matches = sorted(out_dir.glob(f"p{page}-*.jpg")) + sorted(out_dir.glob(f"p{page}.jpg"))
        return matches[0] if matches else None
    except (OSError, subprocess.TimeoutExpired):
        return None


def media_probe(path: Path, ffprobe_bin: Optional[str]) -> tuple[float, bool]:
    """Return ``(duration_seconds, has_audio_stream)``."""
    if not ffprobe_bin:
        return 0.0, False
    try:
        res = subprocess.run(
            [ffprobe_bin, "-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", str(path)],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=15,
            check=False,
        )
        if res.returncode != 0:
            return 0.0, False
        data = json.loads(res.stdout.decode("utf-8", errors="ignore") or "{}")
        duration = float((data.get("format") or {}).get("duration") or 0.0)
        has_audio = any(s.get("codec_type") == "audio" for s in (data.get("streams") or []))
        return max(0.0, duration), has_audio
    except (OSError, ValueError, TypeError, subprocess.TimeoutExpired):
        return 0.0, False


def iter_media_windows(
    duration: float,
    *,
    window_sec: int = WINDOW_SEC,
    max_seconds: Optional[int] = MAX_VIDEO_SECONDS,
) -> Iterator[tuple[float, float]]:
    usable = duration if max_seconds is None else min(duration, float(max_seconds))
    if usable <= 0:
        return
    step = max(5, int(window_sec or WINDOW_SEC))
    start = 0.0
    while start < usable:
        end = min(start + step, usable)
        if end - start >= 0.5 or start == 0.0:
            yield start, end
        start += step


def extract_video_window(
    path: Path,
    start_sec: float,
    end_sec: float,
    has_audio: bool,
    out_dir: Path,
    ffmpeg_bin: str,
    *,
    window_sec: int = WINDOW_SEC,
) -> tuple[list[Path], Optional[Path]]:
    """Extract up to ``window_sec // 5`` JPEG frames (every 5s, max 8) and optional 16kHz mono wav."""
    dur = max(0.5, end_sec - start_sec)
    frames: list[Path] = []
    offsets: list[float] = []
    max_frames = min(8, max(2, int(window_sec or WINDOW_SEC) // FRAME_INTERVAL_SEC))
    interval = max(float(FRAME_INTERVAL_SEC), dur / max_frames)
    t = 0.0
    while t < dur and len(offsets) < max_frames:
        offsets.append(t)
        t += interval
    if not offsets:
        offsets = [0.0]
    for i, off in enumerate(offsets):
        frame_path = out_dir / f"f{i}.jpg"
        try:
            res = subprocess.run(
                [
                    ffmpeg_bin, "-y", "-ss", f"{start_sec + off:.2f}", "-i", str(path),
                    "-frames:v", "1", "-vf", "scale='min(640,iw)':-2", "-q:v", "5", str(frame_path),
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=20,
                check=False,
            )
            if res.returncode == 0 and frame_path.is_file() and frame_path.stat().st_size > 0:
                frames.append(frame_path)
        except (OSError, subprocess.TimeoutExpired):
            continue
    wav_path: Optional[Path] = None
    if has_audio:
        candidate = out_dir / "audio.wav"
        try:
            res = subprocess.run(
                [
                    ffmpeg_bin, "-y", "-ss", f"{start_sec:.2f}", "-t", f"{dur:.2f}", "-i", str(path),
                    "-vn", "-ac", "1", "-ar", "16000", "-f", "wav", str(candidate),
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=25,
                check=False,
            )
            if res.returncode == 0 and candidate.is_file() and candidate.stat().st_size > 100:
                wav_path = candidate
        except (OSError, subprocess.TimeoutExpired):
            wav_path = None
    return frames, wav_path


def extract_audio_window(path: Path, start_sec: float, end_sec: float, out_dir: Path, ffmpeg_bin: str) -> Optional[Path]:
    dur = max(0.5, end_sec - start_sec)
    candidate = out_dir / "audio.wav"
    try:
        res = subprocess.run(
            [
                ffmpeg_bin, "-y", "-ss", f"{start_sec:.2f}", "-t", f"{dur:.2f}", "-i", str(path),
                "-vn", "-ac", "1", "-ar", "16000", "-f", "wav", str(candidate),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=25,
            check=False,
        )
        if res.returncode == 0 and candidate.is_file() and candidate.stat().st_size > 100:
            return candidate
    except (OSError, subprocess.TimeoutExpired):
        return None
    return None


def is_wxgf_file(path: Path) -> bool:
    """Return True if *path* starts with WeChat's proprietary ``wxgf`` container magic bytes."""
    try:
        with path.open("rb") as fh:
            return fh.read(4) == b"wxgf"
    except OSError:
        return False


def prepare_image_file(path: Path, out_dir: Path, *, min_px: int = 0) -> Optional[Path]:
    """Return a ready JPEG/PNG path, skipping tiny icons/wxgf and downscaling oversized images."""
    if is_wxgf_file(path):
        return None
    try:
        from PIL import Image  # type: ignore[import-not-found]
    except ImportError:
        return path if path.suffix.lower() in (".jpg", ".jpeg", ".png") else None
    try:
        with Image.open(path) as img:
            w, h = img.size
            if min_px > 0 and max(w, h) < min_px:
                return None
            if w <= MAX_IMAGE_SIDE and h <= MAX_IMAGE_SIDE and path.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"):
                return path
            rgb = img.convert("RGB")
            rgb.thumbnail((MAX_IMAGE_SIDE, MAX_IMAGE_SIDE))
            target = out_dir / "img.jpg"
            rgb.save(target, format="JPEG", quality=85)
            return target
    except Exception:  # noqa: BLE001 - corrupt or unreadable image must not be fed to LiteRT
        return None


def file_chunk_sha256(file_sha256: str, loc: str) -> str:
    return _sha256_text(f"{file_sha256}\0{loc}")
