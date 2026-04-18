"""AI video generation using Wan2.1-T2V-1.3B via the diffusers library."""

import logging
import subprocess
import shutil
import tempfile
import uuid
from pathlib import Path
from typing import Any, Callable, Optional

from config import AI_OUTPUTS_DIR, DEVICE, MAX_FRAMES, MAX_HEIGHT, MAX_WIDTH, MODEL_ID

logger = logging.getLogger(__name__)

# Guard all heavy imports so the backend starts even without torch/diffusers.
_TORCH_AVAILABLE = False
try:
    import torch
    import numpy as np
    from PIL import Image

    _TORCH_AVAILABLE = True
except ImportError:
    logger.warning("PyTorch/Pillow/numpy not installed. AI generation will be unavailable.")

_DIFFUSERS_AVAILABLE = False
try:
    from diffusers import DiffusionPipeline  # type: ignore[import-untyped]

    _DIFFUSERS_AVAILABLE = True
except ImportError:
    logger.warning("diffusers not installed. AI generation will be unavailable.")


class AIVideoGenerator:
    """Manages the Wan2.1 text-to-video pipeline and generation tasks."""

    def __init__(self) -> None:
        self.model: Any = None
        self.loaded: bool = False
        self.device: str = DEVICE
        self._loading: bool = False
        self.load_progress: float = 0.0
        self.load_stage: str = ""

    # ------------------------------------------------------------------
    # Model lifecycle
    # ------------------------------------------------------------------

    def load_model(self, progress_callback: Optional[Callable[[float, str], None]] = None) -> None:
        """Lazy-load the Wan2.1-T2V pipeline. Safe to call multiple times.

        progress_callback(progress_0_to_1, stage_description)
        """
        if self.loaded:
            logger.info("Model already loaded.")
            return

        if not _TORCH_AVAILABLE or not _DIFFUSERS_AVAILABLE:
            raise RuntimeError(
                "Cannot load model: torch and/or diffusers are not installed. "
                "Install them with: pip install torch diffusers transformers accelerate safetensors"
            )

        if self._loading:
            logger.info("Model is already being loaded in another call.")
            return

        self._loading = True
        self.load_progress = 0.0
        self.load_stage = "Starting..."

        def _report(pct: float, stage: str) -> None:
            self.load_progress = pct
            self.load_stage = stage
            if progress_callback:
                progress_callback(pct, stage)

        try:
            logger.info("Loading model %s on device %s ...", MODEL_ID, self.device)

            # --- Phase 1: Download model files (0% – 70%) ---
            _report(0.02, "Preparing download...")

            try:
                from huggingface_hub import snapshot_download

                # Track cumulative download progress across all files
                _all_bars: list[Any] = []

                class _DownloadProgress:
                    """Custom tqdm-like class passed to snapshot_download for progress tracking."""

                    def __init__(self, *args: Any, **kwargs: Any) -> None:
                        self.total: int = kwargs.get("total", 0) or (args[0] if args else 0) or 0
                        self.n: int = kwargs.get("initial", 0) or 0
                        self.desc: str = kwargs.get("desc", "") or ""
                        self.unit: str = kwargs.get("unit", "") or ""
                        self.unit_scale: bool = kwargs.get("unit_scale", False)
                        self.disable: bool = kwargs.get("disable", False)
                        self.miniters: int = kwargs.get("miniters", 0)
                        self.mininterval: float = kwargs.get("mininterval", 0)
                        self.smoothing: float = kwargs.get("smoothing", 0)
                        self.last_print_n: int = 0
                        self.last_print_t: float = 0
                        self.start_t: float = 0
                        self.pos: int = 0
                        self._bar_id = len(_all_bars)
                        _all_bars.append(self)
                        logger.debug("DownloadProgress init: desc=%s total=%s unit=%s", self.desc, self.total, self.unit)

                    def update(self, n: int = 1) -> None:
                        self.n += n
                        if self.total and self.n > self.total:
                            self.n = self.total
                        self._report_overall()

                    def _report_overall(self) -> None:
                        """Report combined progress across all byte-level bars."""
                        # Find the bytes bar (unit="B")
                        bytes_bars = [b for b in _all_bars if b.unit == "B"]
                        if bytes_bars:
                            b = bytes_bars[0]  # There's one shared bytes bar
                            if b.total > 0:
                                dl_pct = b.n / b.total
                                done_mb = b.n / (1024 * 1024)
                                total_mb = b.total / (1024 * 1024)
                                _report(
                                    0.02 + dl_pct * 0.68,
                                    f"Downloading: {done_mb:.0f} / {total_mb:.0f} MB",
                                )
                                return

                        # Fallback: file-count bar
                        file_bars = [b for b in _all_bars if b.unit != "B" and b.total]
                        if file_bars:
                            b = file_bars[0]
                            _report(
                                0.02 + (b.n / b.total) * 0.68,
                                f"Downloading files: {b.n} / {b.total}",
                            )

                    def close(self) -> None:
                        pass

                    def __enter__(self) -> "_DownloadProgress":
                        return self

                    def __exit__(self, *_: Any) -> None:
                        self.close()

                    def set_description(self, desc: str, refresh: bool = True) -> None:
                        self.desc = desc

                    def set_postfix(self, *_: Any, **__: Any) -> None:
                        pass

                    def set_postfix_str(self, s: str, refresh: bool = True) -> None:
                        pass

                    def refresh(self) -> None:
                        pass

                    def clear(self) -> None:
                        pass

                    def reset(self, total: Any = None) -> None:
                        if total is not None:
                            self.total = total
                        self.n = 0

                    def display(self, *_: Any, **__: Any) -> None:
                        pass

                    def unpause(self) -> None:
                        pass

                    @classmethod
                    def get_lock(cls) -> Any:
                        import threading
                        if not hasattr(cls, '_lock'):
                            cls._lock = threading.Lock()
                        return cls._lock

                    @classmethod
                    def set_lock(cls, lock: Any) -> None:
                        cls._lock = lock

                    def moveto(self, n: int) -> None:
                        pass

                    @classmethod
                    def write(cls, s: str, file: Any = None, end: str = "\n", nolock: bool = False) -> None:
                        pass

                    @classmethod
                    def external_write_mode(cls, *args: Any, **kwargs: Any) -> Any:
                        import contextlib
                        return contextlib.nullcontext()

                _report(0.03, "Starting download...")

                local_dir = snapshot_download(
                    MODEL_ID,
                    tqdm_class=_DownloadProgress,
                )
                logger.info("Model downloaded to: %s", local_dir)

                _report(0.70, "Download complete. Loading pipeline...")
                model_path = local_dir

            except ImportError:
                logger.info("huggingface_hub not available; downloading via diffusers directly.")
                _report(0.05, "Downloading model (progress unavailable)...")
                model_path = MODEL_ID

            # --- Phase 2: Load pipeline into memory (70% – 90%) ---
            _report(0.72, "Loading pipeline into memory...")

            dtype = torch.float16 if self.device == "cuda" else torch.float32

            self.model = DiffusionPipeline.from_pretrained(
                model_path,
                torch_dtype=dtype,
                low_cpu_mem_usage=True,
            )

            _report(0.90, "Configuring device...")

            # --- Phase 3: Move to device (90% – 100%) ---
            if self.device == "cuda":
                try:
                    self.model.enable_model_cpu_offload()
                    logger.info("Enabled model CPU offload for low VRAM usage.")
                except Exception:
                    self.model = self.model.to(self.device)
                    logger.info("CPU offload not supported; moved pipeline to %s.", self.device)
            else:
                self.model = self.model.to(self.device)

            self.loaded = True
            _report(1.0, "Model ready!")
            logger.info("Model loaded successfully.")
        except Exception:
            logger.exception("Failed to load model.")
            self.load_stage = "Failed"
            raise
        finally:
            self._loading = False

    def unload_model(self) -> None:
        """Free GPU/CPU memory occupied by the model."""
        if self.model is not None:
            del self.model
            self.model = None

        self.loaded = False

        if _TORCH_AVAILABLE and torch.cuda.is_available():
            torch.cuda.empty_cache()

        logger.info("Model unloaded and GPU cache cleared.")

    def get_status(self) -> dict[str, Any]:
        """Return current model / hardware status."""
        status: dict[str, Any] = {
            "model_loaded": self.loaded,
            "model_id": MODEL_ID,
            "device": self.device,
            "torch_available": _TORCH_AVAILABLE,
            "diffusers_available": _DIFFUSERS_AVAILABLE,
            "vram_used_mb": None,
            "vram_total_mb": None,
        }

        if _TORCH_AVAILABLE and torch.cuda.is_available():
            try:
                status["vram_used_mb"] = round(torch.cuda.memory_allocated() / 1024 / 1024, 1)
                status["vram_total_mb"] = round(torch.cuda.get_device_properties(0).total_mem / 1024 / 1024, 1)
            except Exception:
                pass

        return status

    # ------------------------------------------------------------------
    # Generation
    # ------------------------------------------------------------------

    def _clamp_dimensions(self, width: int, height: int, num_frames: int) -> tuple[int, int, int]:
        """Clamp requested dimensions to configured maximums."""
        width = min(width, MAX_WIDTH)
        height = min(height, MAX_HEIGHT)
        num_frames = min(num_frames, MAX_FRAMES)
        # Many models require dimensions divisible by 8.
        width = (width // 8) * 8
        height = (height // 8) * 8
        return max(width, 64), max(height, 64), max(num_frames, 1)

    def _frames_to_video(self, frames: list[Any], output_path: Path, fps: int = 8) -> str:
        """Save a list of PIL Images / numpy arrays as an MP4 via ffmpeg."""
        ffmpeg_bin = shutil.which("ffmpeg")
        if not ffmpeg_bin:
            raise RuntimeError("ffmpeg not found on PATH; cannot encode generated video.")

        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp = Path(tmp_dir)
            for i, frame in enumerate(frames):
                if isinstance(frame, np.ndarray):
                    img = Image.fromarray(frame.astype(np.uint8))
                else:
                    img = frame
                img.save(tmp / f"frame_{i:05d}.png")

            cmd = [
                ffmpeg_bin,
                "-y",
                "-framerate", str(fps),
                "-i", str(tmp / "frame_%05d.png"),
                "-c:v", "libx264",
                "-pix_fmt", "yuv420p",
                "-preset", "fast",
                "-crf", "20",
                str(output_path),
            ]
            result = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=120,
                creationflags=subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0,
            )
            if result.returncode != 0:
                raise RuntimeError(f"ffmpeg encoding failed: {result.stderr}")

        return str(output_path)

    def generate_video(
        self,
        prompt: str,
        width: int = 256,
        height: int = 256,
        num_frames: int = 24,
        seed: Optional[int] = None,
        progress_callback: Optional[Callable[[float], None]] = None,
    ) -> str:
        """Generate a video from a text prompt.

        Returns the path to the generated MP4 file.
        """
        if not _TORCH_AVAILABLE or not _DIFFUSERS_AVAILABLE:
            raise RuntimeError(
                "AI generation unavailable: torch and/or diffusers are not installed."
            )

        # Ensure the model is ready.
        if not self.loaded:
            if progress_callback:
                progress_callback(0.05)
            self.load_model()

        width, height, num_frames = self._clamp_dimensions(width, height, num_frames)

        if progress_callback:
            progress_callback(0.1)

        output_dir = Path(AI_OUTPUTS_DIR)
        output_dir.mkdir(parents=True, exist_ok=True)
        output_path = output_dir / f"gen_{uuid.uuid4().hex}.mp4"

        logger.info(
            "Generating video: prompt=%r, size=%dx%d, frames=%d, seed=%s",
            prompt, width, height, num_frames, seed,
        )

        generator = None
        if seed is not None:
            generator = torch.Generator(device="cpu").manual_seed(seed)

        try:
            with torch.no_grad():
                autocast_ctx = (
                    torch.amp.autocast(device_type="cuda", dtype=torch.float16)
                    if self.device == "cuda"
                    else _nullcontext()
                )

                with autocast_ctx:
                    result = self.model(
                        prompt=prompt,
                        width=width,
                        height=height,
                        num_frames=num_frames,
                        generator=generator,
                    )

            if progress_callback:
                progress_callback(0.8)

            # Extract frames from pipeline output.
            frames = self._extract_frames(result)

            # Encode to MP4.
            self._frames_to_video(frames, output_path)

            if progress_callback:
                progress_callback(1.0)

            logger.info("Video generated: %s", output_path)
            return str(output_path)

        except Exception:
            logger.exception("Video generation failed.")
            raise

    def generate_from_image(
        self,
        image_path: str,
        prompt: str,
        width: int = 256,
        height: int = 256,
        num_frames: int = 24,
        seed: Optional[int] = None,
        progress_callback: Optional[Callable[[float], None]] = None,
    ) -> str:
        """Generate a video conditioned on an image.

        If the loaded model does not support image conditioning, falls back to
        text-to-video with the given prompt.
        """
        if not _TORCH_AVAILABLE or not _DIFFUSERS_AVAILABLE:
            raise RuntimeError(
                "AI generation unavailable: torch and/or diffusers are not installed."
            )

        if not self.loaded:
            if progress_callback:
                progress_callback(0.05)
            self.load_model()

        # Check whether the pipeline accepts an ``image`` argument.
        import inspect

        sig = inspect.signature(self.model.__call__)
        if "image" in sig.parameters:
            img = Image.open(image_path).convert("RGB")
            width, height, num_frames = self._clamp_dimensions(width, height, num_frames)

            if progress_callback:
                progress_callback(0.1)

            output_dir = Path(AI_OUTPUTS_DIR)
            output_dir.mkdir(parents=True, exist_ok=True)
            output_path = output_dir / f"gen_{uuid.uuid4().hex}.mp4"

            generator = None
            if seed is not None:
                generator = torch.Generator(device="cpu").manual_seed(seed)

            try:
                with torch.no_grad():
                    autocast_ctx = (
                        torch.amp.autocast(device_type="cuda", dtype=torch.float16)
                        if self.device == "cuda"
                        else _nullcontext()
                    )
                    with autocast_ctx:
                        result = self.model(
                            prompt=prompt,
                            image=img,
                            width=width,
                            height=height,
                            num_frames=num_frames,
                            generator=generator,
                        )

                if progress_callback:
                    progress_callback(0.8)

                frames = self._extract_frames(result)
                self._frames_to_video(frames, output_path)

                if progress_callback:
                    progress_callback(1.0)

                logger.info("Image-conditioned video generated: %s", output_path)
                return str(output_path)

            except Exception:
                logger.exception("Image-conditioned generation failed.")
                raise
        else:
            logger.info(
                "Model does not support image conditioning; falling back to text-to-video."
            )
            return self.generate_video(
                prompt=prompt,
                width=width,
                height=height,
                num_frames=num_frames,
                seed=seed,
                progress_callback=progress_callback,
            )

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _extract_frames(result: Any) -> list[Any]:
        """Pull a list of PIL Images from a diffusers pipeline output."""
        # Different pipeline versions store output differently.
        if hasattr(result, "frames"):
            frames = result.frames
            # Some pipelines return a list of lists (batch dimension).
            if isinstance(frames, list) and len(frames) > 0 and isinstance(frames[0], list):
                frames = frames[0]
            return frames
        if hasattr(result, "images"):
            return result.images
        raise RuntimeError("Could not extract frames from pipeline output.")


class _nullcontext:
    """Minimal no-op context manager (Python 3.6 compat not needed, but keeps
    the import list small)."""

    def __enter__(self) -> None:
        return None

    def __exit__(self, *_: Any) -> None:
        pass
