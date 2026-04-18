"""FastAPI backend for the local video editor with AI video generation."""

import json
import logging
import os
import shutil
import uuid
from pathlib import Path
from typing import Any, Optional

from fastapi import BackgroundTasks, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from config import AI_OUTPUTS_DIR, BACKEND_PORT, DEFAULT_FRAMES, MEDIA_DIR, PROJECTS_DIR
from ffmpeg_processor import FFmpegProcessor
from ai_generator import AIVideoGenerator

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# App setup
# ---------------------------------------------------------------------------

app = FastAPI(
    title="Video Editor Backend",
    version="1.0.0",
    description="Local video editor backend with AI generation capabilities.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        f"http://localhost:{BACKEND_PORT}",
        f"http://127.0.0.1:{BACKEND_PORT}",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Singletons
ffmpeg = FFmpegProcessor()
ai_gen = AIVideoGenerator()

# Background task tracking: task_id -> {status, progress, result, error}
tasks: dict[str, dict[str, Any]] = {}

# ---------------------------------------------------------------------------
# Pydantic models
# ---------------------------------------------------------------------------


class ImportLocalRequest(BaseModel):
    path: str


class ThumbnailRequest(BaseModel):
    video_path: str
    time: float = 0


class WaveformRequest(BaseModel):
    audio_path: str
    width: int = 800
    height: int = 100


class ExportRequest(BaseModel):
    project: dict
    output_filename: Optional[str] = None


class AIGenerateRequest(BaseModel):
    prompt: str
    width: int = 256
    height: int = 256
    num_frames: int = DEFAULT_FRAMES
    seed: Optional[int] = None
    image_path: Optional[str] = None


class ProjectSaveRequest(BaseModel):
    name: str
    data: dict


class ProjectLoadRequest(BaseModel):
    name: str


# ---------------------------------------------------------------------------
# Static file mounts
# ---------------------------------------------------------------------------

# Serve uploaded / imported media
media_path = Path(MEDIA_DIR)
media_path.mkdir(parents=True, exist_ok=True)
app.mount("/media-files", StaticFiles(directory=str(media_path)), name="media-files")

# Serve AI outputs
ai_path = Path(AI_OUTPUTS_DIR)
ai_path.mkdir(parents=True, exist_ok=True)
app.mount("/ai-files", StaticFiles(directory=str(ai_path)), name="ai-files")

# Serve the built React frontend from ../dist or bundled dist.
import sys as _sys
if getattr(_sys, 'frozen', False):
    # PyInstaller bundle: dist is in _MEIPASS
    dist_dir = Path(_sys._MEIPASS) / "dist"
else:
    dist_dir = Path(__file__).resolve().parent.parent / "dist"

# ---------------------------------------------------------------------------
# Startup
# ---------------------------------------------------------------------------


@app.on_event("startup")
async def on_startup() -> None:
    logger.info("Video Editor backend starting up.")
    logger.info("  Media dir:      %s", Path(MEDIA_DIR).resolve())
    logger.info("  Projects dir:   %s", Path(PROJECTS_DIR).resolve())
    logger.info("  AI outputs dir: %s", Path(AI_OUTPUTS_DIR).resolve())
    logger.info("  Frontend dist:  %s (exists=%s)", dist_dir, dist_dir.exists())
    logger.info("  URL: http://127.0.0.1:%d", BACKEND_PORT)


# ---------------------------------------------------------------------------
# API: Media import
# ---------------------------------------------------------------------------


@app.post("/api/import")
async def import_file(file: UploadFile = File(...)) -> JSONResponse:
    """Accept a file upload, save it to the media directory, and return info."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="No filename provided.")

    safe_name = f"{uuid.uuid4().hex}_{file.filename}"
    dest = media_path / safe_name

    try:
        with open(dest, "wb") as f:
            contents = await file.read()
            f.write(contents)
    except Exception as exc:
        logger.exception("Failed to save uploaded file.")
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    # Try to get media info
    info: dict[str, Any] = {"filename": safe_name, "path": str(dest.resolve())}
    try:
        info.update(ffmpeg.get_media_info(str(dest)))
    except Exception as exc:
        logger.warning("Could not probe uploaded file: %s", exc)

    return JSONResponse(content=info)


@app.post("/api/import-local")
async def import_local(req: ImportLocalRequest) -> JSONResponse:
    """Import a file already on the local filesystem (copy to media dir)."""
    src = Path(req.path)
    if not src.exists():
        raise HTTPException(status_code=404, detail=f"File not found: {req.path}")

    safe_name = f"{uuid.uuid4().hex}_{src.name}"
    dest = media_path / safe_name

    try:
        shutil.copy2(str(src), str(dest))
    except Exception as exc:
        logger.exception("Failed to copy local file.")
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    info: dict[str, Any] = {"filename": safe_name, "path": str(dest.resolve())}
    try:
        info.update(ffmpeg.get_media_info(str(dest)))
    except Exception as exc:
        logger.warning("Could not probe local file: %s", exc)

    return JSONResponse(content=info)


# ---------------------------------------------------------------------------
# API: Media serving & info
# ---------------------------------------------------------------------------


@app.get("/api/media/{filename:path}")
async def serve_media(filename: str) -> FileResponse:
    """Serve a media file from the media directory."""
    file_path = media_path / filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Media file not found.")
    return FileResponse(str(file_path))


@app.get("/api/media-info")
async def media_info(path: str = Query(..., description="Path to media file")) -> JSONResponse:
    """Return ffprobe metadata for the given file path."""
    try:
        info = ffmpeg.get_media_info(path)
        return JSONResponse(content=info)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="File not found.")
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc))


# ---------------------------------------------------------------------------
# API: Thumbnails & waveforms
# ---------------------------------------------------------------------------


@app.post("/api/thumbnail")
async def create_thumbnail(req: ThumbnailRequest) -> FileResponse:
    """Generate a JPEG thumbnail from a video and return it."""
    out_name = f"thumb_{uuid.uuid4().hex}.jpg"
    out_path = media_path / "thumbnails" / out_name
    try:
        ffmpeg.generate_thumbnail(req.video_path, str(out_path), time=req.time)
        return FileResponse(str(out_path), media_type="image/jpeg")
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Source video not found.")
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/waveform")
async def create_waveform(req: WaveformRequest) -> FileResponse:
    """Generate a waveform PNG from an audio file and return it."""
    out_name = f"wave_{uuid.uuid4().hex}.png"
    out_path = media_path / "waveforms" / out_name
    try:
        ffmpeg.generate_waveform(req.audio_path, str(out_path), width=req.width, height=req.height)
        return FileResponse(str(out_path), media_type="image/png")
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Source audio not found.")
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc))


# ---------------------------------------------------------------------------
# API: Export
# ---------------------------------------------------------------------------


def _run_export(task_id: str, project: dict, output_path: str) -> None:
    """Background worker for project export."""
    try:
        tasks[task_id]["status"] = "running"

        def on_progress(pct: float) -> None:
            tasks[task_id]["progress"] = round(pct * 100, 1)

        result_path = ffmpeg.export_project(project, output_path, progress_callback=on_progress)
        tasks[task_id].update({"status": "done", "progress": 100, "result": result_path})
    except Exception as exc:
        logger.exception("Export task %s failed.", task_id)
        tasks[task_id].update({"status": "error", "error": str(exc)})


@app.post("/api/export")
async def start_export(req: ExportRequest, background_tasks: BackgroundTasks) -> JSONResponse:
    """Start a project export as a background task."""
    task_id = uuid.uuid4().hex
    out_name = req.output_filename or f"export_{task_id}.mp4"
    output_path = str((Path(PROJECTS_DIR) / out_name).resolve())

    tasks[task_id] = {"status": "pending", "progress": 0, "result": None, "error": None}
    background_tasks.add_task(_run_export, task_id, req.project, output_path)

    return JSONResponse(content={"task_id": task_id})


@app.get("/api/export/{task_id}/status")
async def export_status(task_id: str) -> JSONResponse:
    """Get the current status of an export task."""
    task = tasks.get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    return JSONResponse(content={"task_id": task_id, **task})


# ---------------------------------------------------------------------------
# API: AI Generation
# ---------------------------------------------------------------------------


def _run_ai_generate(task_id: str, req: AIGenerateRequest) -> None:
    """Background worker for AI video generation."""
    try:
        tasks[task_id]["status"] = "running"

        def on_progress(pct: float) -> None:
            tasks[task_id]["progress"] = round(pct * 100, 1)

        if req.image_path:
            result_path = ai_gen.generate_from_image(
                image_path=req.image_path,
                prompt=req.prompt,
                width=req.width,
                height=req.height,
                num_frames=req.num_frames,
                seed=req.seed,
                progress_callback=on_progress,
            )
        else:
            result_path = ai_gen.generate_video(
                prompt=req.prompt,
                width=req.width,
                height=req.height,
                num_frames=req.num_frames,
                seed=req.seed,
                progress_callback=on_progress,
            )

        tasks[task_id].update({"status": "done", "progress": 100, "result": result_path})
    except Exception as exc:
        logger.exception("AI generation task %s failed.", task_id)
        tasks[task_id].update({"status": "error", "error": str(exc)})


@app.post("/api/ai/generate")
async def start_ai_generate(req: AIGenerateRequest, background_tasks: BackgroundTasks) -> JSONResponse:
    """Start AI video generation as a background task."""
    task_id = uuid.uuid4().hex
    tasks[task_id] = {"status": "pending", "progress": 0, "result": None, "error": None}
    background_tasks.add_task(_run_ai_generate, task_id, req)
    return JSONResponse(content={"task_id": task_id})


@app.get("/api/ai/status/{task_id}")
async def ai_status(task_id: str) -> JSONResponse:
    """Get the current status of an AI generation task."""
    task = tasks.get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    return JSONResponse(content={"task_id": task_id, **task})


@app.get("/api/ai/model-status")
async def model_status() -> JSONResponse:
    """Return whether the AI model is currently loaded and device info."""
    return JSONResponse(content=ai_gen.get_status())


@app.get("/api/ai/load-progress")
async def load_progress() -> JSONResponse:
    """Return live loading progress from the AI generator."""
    return JSONResponse(content={
        "progress": round(ai_gen.load_progress * 100, 1),
        "stage": ai_gen.load_stage,
        "loading": ai_gen._loading,
        "loaded": ai_gen.loaded,
    })


@app.post("/api/ai/load-model")
async def load_model(background_tasks: BackgroundTasks) -> JSONResponse:
    """Trigger model loading in the background."""
    task_id = uuid.uuid4().hex
    tasks[task_id] = {"status": "pending", "progress": 0, "result": None, "error": None, "stage": "Starting..."}

    def _load(tid: str) -> None:
        try:
            tasks[tid]["status"] = "running"

            def on_progress(pct: float, stage: str) -> None:
                tasks[tid]["progress"] = round(pct * 100, 1)
                tasks[tid]["stage"] = stage

            ai_gen.load_model(progress_callback=on_progress)
            tasks[tid].update({"status": "done", "progress": 100, "result": "Model loaded.", "stage": "Model ready!"})
        except Exception as exc:
            logger.exception("Model loading failed.")
            tasks[tid].update({"status": "error", "error": str(exc), "stage": "Failed"})

    background_tasks.add_task(_load, task_id)
    return JSONResponse(content={"task_id": task_id})


@app.post("/api/ai/unload-model")
async def unload_model() -> JSONResponse:
    """Unload the AI model to free GPU/CPU memory."""
    ai_gen.unload_model()
    return JSONResponse(content={"status": "unloaded"})


# ---------------------------------------------------------------------------
# API: Project save / load
# ---------------------------------------------------------------------------


@app.post("/api/project/save")
async def save_project(req: ProjectSaveRequest) -> JSONResponse:
    """Persist a project JSON file to the projects directory."""
    projects = Path(PROJECTS_DIR)
    projects.mkdir(parents=True, exist_ok=True)
    safe_name = "".join(c if c.isalnum() or c in "-_ " else "_" for c in req.name)
    file_path = projects / f"{safe_name}.json"

    try:
        file_path.write_text(json.dumps(req.data, indent=2), encoding="utf-8")
    except Exception as exc:
        logger.exception("Failed to save project.")
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    return JSONResponse(content={"path": str(file_path.resolve()), "name": safe_name})


@app.post("/api/project/load")
async def load_project(req: ProjectLoadRequest) -> JSONResponse:
    """Load a project JSON file from the projects directory."""
    projects = Path(PROJECTS_DIR)
    safe_name = "".join(c if c.isalnum() or c in "-_ " else "_" for c in req.name)
    file_path = projects / f"{safe_name}.json"

    if not file_path.exists():
        raise HTTPException(status_code=404, detail=f"Project not found: {req.name}")

    try:
        data = json.loads(file_path.read_text(encoding="utf-8"))
    except Exception as exc:
        logger.exception("Failed to load project.")
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    return JSONResponse(content={"name": safe_name, "data": data})


# ---------------------------------------------------------------------------
# API: Filesystem browser
# ---------------------------------------------------------------------------

ALLOWED_MEDIA_EXTENSIONS: set[str] = {
    ".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v",      # video
    ".mp3", ".wav", ".aac", ".flac", ".ogg", ".m4a",       # audio
    ".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp", ".tiff",  # image
}


@app.get("/api/files/browse")
async def browse_files(path: str = Query("", description="Directory to browse")) -> JSONResponse:
    """Browse the local filesystem for media files."""
    browse_path = Path(path) if path else Path.home()

    if not browse_path.exists():
        raise HTTPException(status_code=404, detail="Path does not exist.")
    if not browse_path.is_dir():
        raise HTTPException(status_code=400, detail="Path is not a directory.")

    entries: list[dict[str, Any]] = []

    # Add parent directory entry
    if browse_path.parent != browse_path:
        entries.append({
            "name": "..",
            "path": str(browse_path.parent),
            "type": "directory",
            "size": 0,
        })

    try:
        for item in sorted(browse_path.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower())):
            try:
                if item.name.startswith("."):
                    continue  # Skip hidden files
                if item.is_dir():
                    entries.append({
                        "name": item.name,
                        "path": str(item),
                        "type": "directory",
                        "size": 0,
                    })
                elif item.suffix.lower() in ALLOWED_MEDIA_EXTENSIONS:
                    entries.append({
                        "name": item.name,
                        "path": str(item),
                        "type": "file",
                        "size": item.stat().st_size,
                        "extension": item.suffix.lower(),
                    })
            except PermissionError:
                continue  # Skip files/dirs we can't access
    except PermissionError:
        raise HTTPException(status_code=403, detail="Permission denied for this directory.")

    return JSONResponse(content={"path": str(browse_path), "entries": entries})


# ---------------------------------------------------------------------------
# Frontend SPA catch-all
# ---------------------------------------------------------------------------

# Mount static assets from dist (JS, CSS, etc.) if the build exists.
if dist_dir.exists():
    app.mount("/assets", StaticFiles(directory=str(dist_dir / "assets")), name="frontend-assets")


@app.get("/")
async def serve_root() -> FileResponse:
    """Serve the React SPA index.html."""
    index = dist_dir / "index.html"
    if index.exists():
        return FileResponse(str(index))
    return FileResponse(
        str(index),
        status_code=200,
    ) if index.exists() else JSONResponse(
        content={"message": "Video Editor API is running. Frontend not built yet. Run 'npm run build' in the project root."},
        status_code=200,
    )


# SPA catch-all: serve index.html for any unmatched route so client-side
# routing works.
@app.get("/{full_path:path}")
async def spa_catch_all(request: Request, full_path: str) -> Any:
    """Catch-all route for the SPA. Serve index.html for non-API, non-file routes."""
    # Don't interfere with API routes (they're already registered above).
    if full_path.startswith("api/") or full_path.startswith("media-files/") or full_path.startswith("ai-files/"):
        raise HTTPException(status_code=404, detail="Not found.")

    # Try to serve a static file from dist first.
    static_file = dist_dir / full_path
    if static_file.exists() and static_file.is_file():
        return FileResponse(str(static_file))

    # Fall back to index.html for client-side routing.
    index = dist_dir / "index.html"
    if index.exists():
        return FileResponse(str(index))

    raise HTTPException(status_code=404, detail="Frontend not built. Run 'npm run build'.")


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "main:app",
        host="127.0.0.1",
        port=BACKEND_PORT,
        reload=True,
        log_level="info",
    )
