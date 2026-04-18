"""FFmpeg-based media processing for the video editor."""

import json
import logging
import subprocess
import shutil
from pathlib import Path
from typing import Any, Callable, Optional

logger = logging.getLogger(__name__)


class FFmpegProcessor:
    """Handles all FFmpeg/FFprobe operations for media processing."""

    def __init__(self) -> None:
        self._ffmpeg = self._find_binary("ffmpeg")
        self._ffprobe = self._find_binary("ffprobe")
        if not self._ffmpeg:
            logger.warning("ffmpeg not found on PATH. Export features will be unavailable.")
        if not self._ffprobe:
            logger.warning("ffprobe not found on PATH. Media info features will be unavailable.")

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _find_binary(name: str) -> Optional[str]:
        """Locate a binary on the system PATH or in the backend directory."""
        # Check local backend directory first
        local = Path(__file__).resolve().parent / (name + ".exe")
        if local.exists():
            return str(local)
        local_no_ext = Path(__file__).resolve().parent / name
        if local_no_ext.exists():
            return str(local_no_ext)
        return shutil.which(name)

    def _run(
        self,
        cmd: list[str],
        *,
        capture: bool = True,
        timeout: int = 300,
    ) -> subprocess.CompletedProcess[str]:
        """Run a subprocess and return the result."""
        logger.debug("Running command: %s", " ".join(cmd))
        try:
            result = subprocess.run(
                cmd,
                capture_output=capture,
                text=True,
                timeout=timeout,
                creationflags=subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0,
            )
            if result.returncode != 0:
                logger.error("Command failed (rc=%d): %s\nstderr: %s", result.returncode, " ".join(cmd), result.stderr)
            return result
        except subprocess.TimeoutExpired:
            logger.error("Command timed out after %ds: %s", timeout, " ".join(cmd))
            raise
        except FileNotFoundError as exc:
            logger.error("Binary not found: %s", exc)
            raise RuntimeError(f"Required binary not found: {cmd[0]}") from exc

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def get_media_info(self, file_path: str) -> dict[str, Any]:
        """Use ffprobe to extract media metadata.

        Returns a dict with keys: duration, width, height, video_codec,
        audio_codec, fps, format_name, file_size.
        """
        if not self._ffprobe:
            raise RuntimeError("ffprobe is not available on this system.")

        path = Path(file_path)
        if not path.exists():
            raise FileNotFoundError(f"File not found: {file_path}")

        cmd = [
            self._ffprobe,
            "-v", "quiet",
            "-print_format", "json",
            "-show_format",
            "-show_streams",
            str(path),
        ]
        result = self._run(cmd)
        if result.returncode != 0:
            raise RuntimeError(f"ffprobe failed: {result.stderr}")

        probe: dict = json.loads(result.stdout)
        info: dict[str, Any] = {
            "file_path": str(path),
            "file_size": path.stat().st_size,
            "duration": 0.0,
            "width": 0,
            "height": 0,
            "fps": 0.0,
            "video_codec": None,
            "audio_codec": None,
            "format_name": None,
        }

        # Format-level info
        fmt = probe.get("format", {})
        info["duration"] = float(fmt.get("duration", 0))
        info["format_name"] = fmt.get("format_name")

        # Stream-level info
        for stream in probe.get("streams", []):
            codec_type = stream.get("codec_type")
            if codec_type == "video" and info["video_codec"] is None:
                info["video_codec"] = stream.get("codec_name")
                info["width"] = int(stream.get("width", 0))
                info["height"] = int(stream.get("height", 0))
                # Parse fps from r_frame_rate (e.g. "30/1")
                rfr = stream.get("r_frame_rate", "0/1")
                try:
                    num, den = rfr.split("/")
                    info["fps"] = round(int(num) / int(den), 3) if int(den) != 0 else 0.0
                except (ValueError, ZeroDivisionError):
                    info["fps"] = 0.0
            elif codec_type == "audio" and info["audio_codec"] is None:
                info["audio_codec"] = stream.get("codec_name")

        return info

    def generate_thumbnail(
        self,
        video_path: str,
        output_path: str,
        time: float = 0,
    ) -> str:
        """Extract a single frame from a video as a JPEG thumbnail."""
        if not self._ffmpeg:
            raise RuntimeError("ffmpeg is not available on this system.")

        src = Path(video_path)
        dst = Path(output_path)
        if not src.exists():
            raise FileNotFoundError(f"Video not found: {video_path}")

        dst.parent.mkdir(parents=True, exist_ok=True)

        cmd = [
            self._ffmpeg,
            "-y",
            "-ss", str(time),
            "-i", str(src),
            "-frames:v", "1",
            "-q:v", "2",
            str(dst),
        ]
        result = self._run(cmd)
        if result.returncode != 0:
            raise RuntimeError(f"Thumbnail generation failed: {result.stderr}")

        return str(dst)

    def generate_waveform(
        self,
        audio_path: str,
        output_path: str,
        width: int = 800,
        height: int = 100,
    ) -> str:
        """Generate a waveform image from an audio file."""
        if not self._ffmpeg:
            raise RuntimeError("ffmpeg is not available on this system.")

        src = Path(audio_path)
        dst = Path(output_path)
        if not src.exists():
            raise FileNotFoundError(f"Audio file not found: {audio_path}")

        dst.parent.mkdir(parents=True, exist_ok=True)

        cmd = [
            self._ffmpeg,
            "-y",
            "-i", str(src),
            "-filter_complex",
            f"showwavespic=s={width}x{height}:colors=#3b82f6",
            "-frames:v", "1",
            str(dst),
        ]
        result = self._run(cmd)
        if result.returncode != 0:
            raise RuntimeError(f"Waveform generation failed: {result.stderr}")

        return str(dst)

    def export_project(
        self,
        project_data: dict,
        output_path: str,
        progress_callback: Optional[Callable[[float], None]] = None,
    ) -> str:
        """Export a project timeline to an MP4 file.

        ``project_data`` is expected to have the structure::

            {
                "timeline": {
                    "duration": <float>,
                    "tracks": [
                        {
                            "type": "video" | "audio",
                            "clips": [
                                {
                                    "source": "<path>",
                                    "start": <float>,       # position on timeline
                                    "trimStart": <float>,   # source trim-in
                                    "trimEnd": <float>,     # source trim-out (optional)
                                    "duration": <float>,
                                    "speed": <float>,       # playback speed (default 1)
                                    "effects": {
                                        "brightness": <float>,
                                        "contrast": <float>,
                                        "saturation": <float>,
                                        "blur": <float>,
                                    },
                                    "text": {               # optional text overlay
                                        "content": "<str>",
                                        "x": <int>,
                                        "y": <int>,
                                        "fontSize": <int>,
                                        "color": "<str>",
                                    }
                                }
                            ]
                        }
                    ]
                },
                "output": {
                    "width": <int>,
                    "height": <int>,
                    "fps": <int>,
                }
            }
        """
        if not self._ffmpeg:
            raise RuntimeError("ffmpeg is not available on this system.")

        dst = Path(output_path)
        dst.parent.mkdir(parents=True, exist_ok=True)

        timeline = project_data.get("timeline", {})
        output_cfg = project_data.get("output", {})
        total_duration = float(timeline.get("duration", 10))
        out_w = int(output_cfg.get("width", 1920))
        out_h = int(output_cfg.get("height", 1080))
        out_fps = int(output_cfg.get("fps", 30))

        tracks: list[dict] = timeline.get("tracks", [])

        inputs: list[str] = []
        filter_parts: list[str] = []
        overlay_chain: list[str] = []
        audio_inputs: list[str] = []
        input_idx = 0

        # Base black background
        filter_parts.append(
            f"color=c=black:s={out_w}x{out_h}:d={total_duration}:r={out_fps}[base]"
        )
        current_video = "base"

        for track in tracks:
            track_type = track.get("type", "video")
            for clip in track.get("clips", []):
                source = clip.get("source", "")
                if not Path(source).exists():
                    logger.warning("Clip source not found, skipping: %s", source)
                    continue

                clip_start = float(clip.get("start", 0))
                trim_start = float(clip.get("trimStart", 0))
                clip_duration = float(clip.get("duration", 5))
                speed = float(clip.get("speed", 1.0))
                effects = clip.get("effects", {})
                text = clip.get("text")

                inputs.extend(["-i", source])
                stream_label = f"[{input_idx}:v]"
                current_label = f"v{input_idx}"

                if track_type == "video":
                    # Trim
                    trim_end = trim_start + clip_duration * speed
                    filter_parts.append(
                        f"{stream_label}trim=start={trim_start}:end={trim_end},"
                        f"setpts=PTS-STARTPTS[trimmed{input_idx}]"
                    )
                    prev = f"trimmed{input_idx}"

                    # Speed adjustment
                    if speed != 1.0:
                        pts_factor = 1.0 / speed
                        filter_parts.append(
                            f"[{prev}]setpts={pts_factor}*PTS[speed{input_idx}]"
                        )
                        prev = f"speed{input_idx}"

                    # Scale to output resolution
                    filter_parts.append(
                        f"[{prev}]scale={out_w}:{out_h}:force_original_aspect_ratio=decrease,"
                        f"pad={out_w}:{out_h}:(ow-iw)/2:(oh-ih)/2[scaled{input_idx}]"
                    )
                    prev = f"scaled{input_idx}"

                    # Effects
                    eq_parts: list[str] = []
                    if effects.get("brightness") is not None:
                        eq_parts.append(f"brightness={float(effects['brightness'])}")
                    if effects.get("contrast") is not None:
                        eq_parts.append(f"contrast={float(effects['contrast'])}")
                    if effects.get("saturation") is not None:
                        eq_parts.append(f"saturation={float(effects['saturation'])}")
                    if eq_parts:
                        eq_str = ":".join(eq_parts)
                        filter_parts.append(f"[{prev}]eq={eq_str}[eq{input_idx}]")
                        prev = f"eq{input_idx}"

                    if effects.get("blur"):
                        blur_val = float(effects["blur"])
                        if blur_val > 0:
                            # boxblur takes luma_radius:luma_power
                            filter_parts.append(
                                f"[{prev}]boxblur={blur_val}:{int(max(1, blur_val))}[blur{input_idx}]"
                            )
                            prev = f"blur{input_idx}"

                    # Text overlay
                    if text and text.get("content"):
                        content = text["content"].replace("'", "\\'").replace(":", "\\:")
                        tx = int(text.get("x", 10))
                        ty = int(text.get("y", 10))
                        font_size = int(text.get("fontSize", 24))
                        color = text.get("color", "white")
                        filter_parts.append(
                            f"[{prev}]drawtext=text='{content}':"
                            f"x={tx}:y={ty}:fontsize={font_size}:"
                            f"fontcolor={color}[txt{input_idx}]"
                        )
                        prev = f"txt{input_idx}"

                    current_label = prev

                    # Overlay onto the current composite with timeline enable
                    overlay_out = f"ov{input_idx}"
                    enable_expr = f"between(t\\,{clip_start}\\,{clip_start + clip_duration})"
                    filter_parts.append(
                        f"[{current_video}][{current_label}]overlay="
                        f"enable='{enable_expr}':eof_action=pass[{overlay_out}]"
                    )
                    current_video = overlay_out

                if track_type == "audio" or track_type == "video":
                    # Grab audio from this input if it has an audio stream
                    delay_ms = int(clip_start * 1000)
                    audio_label = f"a{input_idx}"
                    filter_parts.append(
                        f"[{input_idx}:a]atrim=start={trim_start}:duration={clip_duration},"
                        f"asetpts=PTS-STARTPTS,"
                        f"adelay={delay_ms}|{delay_ms}[{audio_label}]"
                    )
                    audio_inputs.append(f"[{audio_label}]")

                input_idx += 1

        # Mix audio
        if audio_inputs:
            amix_inputs = "".join(audio_inputs)
            filter_parts.append(
                f"{amix_inputs}amix=inputs={len(audio_inputs)}:duration=longest[aout]"
            )
            audio_map = ["-map", "[aout]"]
        else:
            # Generate silent audio
            filter_parts.append(
                f"anullsrc=channel_layout=stereo:sample_rate=44100[aout]"
            )
            audio_map = ["-map", "[aout]", "-shortest"]

        filter_complex = ";\n".join(filter_parts)

        cmd = [
            self._ffmpeg,
            "-y",
            *inputs,
            "-filter_complex", filter_complex,
            "-map", f"[{current_video}]",
            *audio_map,
            "-c:v", "libx264",
            "-preset", "medium",
            "-crf", "23",
            "-c:a", "aac",
            "-b:a", "192k",
            "-t", str(total_duration),
            "-movflags", "+faststart",
            str(dst),
        ]

        if progress_callback:
            progress_callback(0.1)

        # Run the export with a longer timeout for large projects
        result = self._run(cmd, timeout=3600)
        if result.returncode != 0:
            raise RuntimeError(f"Export failed: {result.stderr}")

        if progress_callback:
            progress_callback(1.0)

        logger.info("Export complete: %s", dst)
        return str(dst)

    def create_proxy(
        self,
        input_path: str,
        output_path: str,
        width: int = 640,
    ) -> str:
        """Create a low-resolution proxy copy of a video for preview."""
        if not self._ffmpeg:
            raise RuntimeError("ffmpeg is not available on this system.")

        src = Path(input_path)
        dst = Path(output_path)
        if not src.exists():
            raise FileNotFoundError(f"Source file not found: {input_path}")

        dst.parent.mkdir(parents=True, exist_ok=True)

        cmd = [
            self._ffmpeg,
            "-y",
            "-i", str(src),
            "-vf", f"scale={width}:-2",
            "-c:v", "libx264",
            "-preset", "ultrafast",
            "-crf", "28",
            "-c:a", "aac",
            "-b:a", "128k",
            str(dst),
        ]
        result = self._run(cmd)
        if result.returncode != 0:
            raise RuntimeError(f"Proxy creation failed: {result.stderr}")

        logger.info("Proxy created: %s", dst)
        return str(dst)
