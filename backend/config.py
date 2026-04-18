"""Configuration for the video editor backend."""

import logging
import os
import sys
from pathlib import Path

logger = logging.getLogger(__name__)

# Detect if running as PyInstaller bundle
FROZEN = getattr(sys, 'frozen', False)

# Base path: when frozen, use the directory next to the exe for user data
if FROZEN:
    _exe_dir = Path(sys.executable).resolve().parent
    _data_base = _exe_dir / "editor_data"
else:
    _data_base = Path(__file__).resolve().parent

# Server
BACKEND_PORT: int = 8420

# Directories (writable, next to exe or in backend/)
PROJECTS_DIR: str = str(_data_base / "projects")
MEDIA_DIR: str = str(_data_base / "media")
AI_OUTPUTS_DIR: str = str(_data_base / "ai_outputs")

# AI Model
MODEL_ID: str = "Wan-AI/Wan2.1-T2V-1.3B"

# Video constraints
MAX_WIDTH: int = 512
MAX_HEIGHT: int = 512
MAX_FRAMES: int = 48
DEFAULT_FRAMES: int = 24

# Device detection
try:
    import torch

    DEVICE: str = "cuda" if torch.cuda.is_available() else "cpu"
    logger.info("PyTorch detected. Device: %s", DEVICE)
except ImportError:
    DEVICE = "cpu"
    logger.warning("PyTorch not installed. AI features will be unavailable.")

# Ensure all directories exist on import
for _dir in (PROJECTS_DIR, MEDIA_DIR, AI_OUTPUTS_DIR):
    Path(_dir).mkdir(parents=True, exist_ok=True)
    logger.debug("Ensured directory exists: %s", _dir)
