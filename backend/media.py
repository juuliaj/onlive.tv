"""Shared ffmpeg helpers for thumbnail extraction and recording remux.

Used by both the upload router (local file -> thumbnail) and the live
router (HLS/RTMP source -> snapshot, recorded segment -> playable MP4).
"""

import asyncio
import logging
import subprocess
from pathlib import Path

logger = logging.getLogger(__name__)


async def extract_first_frame(source: str, thumbnail_path: Path, timeout: int = 30) -> bool:
    """Writes a single frame from source to thumbnail_path as a JPEG via ffmpeg.

    source may be a local file path or a stream URL (e.g. an HLS manifest).

    Returns:
        bool: True if a thumbnail was written, False if extraction failed.
        Extraction failure is non-fatal to the caller -- content without a
        thumbnail still publishes.
    """
    try:
        result = await asyncio.to_thread(
            subprocess.run,
            [
                "ffmpeg", "-y",
                "-i", source,
                "-vframes", "1",
                "-update", "1",
                "-q:v", "3",
                str(thumbnail_path),
            ],
            capture_output=True,
            timeout=timeout,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("Thumbnail extraction failed for %s: %s", source, exc)
        return False

    if result.returncode != 0 or not thumbnail_path.exists():
        logger.warning(
            "ffmpeg could not extract a thumbnail for %s: %s",
            source,
            result.stderr.decode(errors="replace").strip(),
        )
        return False
    return True


async def remux_to_faststart_mp4(segment_path: Path, destination_path: Path, timeout: int = 300) -> bool:
    """Remuxes a recorded segment into a faststart-layout MP4 via ffmpeg.

    This is a stream copy (-c copy), not a re-encode -- it only rewrites the
    container so the moov atom is at the front, which the existing
    progressive/Range-based player needs for clean seeking.

    Returns:
        bool: True if the remux succeeded, False otherwise.
    """
    try:
        result = await asyncio.to_thread(
            subprocess.run,
            [
                "ffmpeg", "-y",
                "-i", str(segment_path),
                "-c", "copy",
                "-movflags", "+faststart",
                str(destination_path),
            ],
            capture_output=True,
            timeout=timeout,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("Recording remux failed for %s: %s", segment_path, exc)
        return False

    if result.returncode != 0 or not destination_path.exists():
        logger.warning(
            "ffmpeg could not remux recording %s: %s",
            segment_path,
            result.stderr.decode(errors="replace").strip(),
        )
        return False
    return True
