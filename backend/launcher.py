"""
Local Video Editor — Desktop Launcher
Starts the FastAPI backend and opens the browser.
"""

import os
import sys
import time
import socket
import webbrowser
import threading
import subprocess
from pathlib import Path


def get_base_path() -> Path:
    """Get the base path — works both in dev and PyInstaller bundle."""
    if getattr(sys, 'frozen', False):
        return Path(sys._MEIPASS)
    return Path(__file__).resolve().parent


def is_port_in_use(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(('127.0.0.1', port)) == 0


def wait_for_server(port: int, timeout: int = 30) -> bool:
    start = time.time()
    while time.time() - start < timeout:
        if is_port_in_use(port):
            return True
        time.sleep(0.3)
    return False


def open_browser(port: int) -> None:
    """Wait for the server to be ready, then open the browser."""
    if wait_for_server(port):
        time.sleep(0.5)  # small extra delay for routes to register
        webbrowser.open(f'http://127.0.0.1:{port}')
    else:
        print(f"WARNING: Server did not start within timeout on port {port}")


def main() -> None:
    base = get_base_path()
    port = 8420

    # Check if port is already in use
    if is_port_in_use(port):
        print(f"Port {port} is already in use. Opening browser...")
        webbrowser.open(f'http://127.0.0.1:{port}')
        return

    # Set up environment
    os.environ['PYTHONDONTWRITEBYTECODE'] = '1'

    # If frozen (exe), the backend files are bundled
    if getattr(sys, 'frozen', False):
        # Add base path to sys.path so backend modules can be imported
        sys.path.insert(0, str(base / 'backend'))
        os.chdir(str(base / 'backend'))

        # Set ffmpeg path if bundled
        ffmpeg_path = base / 'backend' / 'ffmpeg.exe'
        if ffmpeg_path.exists():
            os.environ['PATH'] = str(ffmpeg_path.parent) + os.pathsep + os.environ.get('PATH', '')
    else:
        os.chdir(str(base))

    print("=" * 50)
    print("  Local Video Editor")
    print("=" * 50)
    print(f"  Starting server on http://127.0.0.1:{port}")
    print("  Press Ctrl+C to stop")
    print("=" * 50)
    print()

    # Open browser in background thread
    browser_thread = threading.Thread(target=open_browser, args=(port,), daemon=True)
    browser_thread.start()

    # Start the server
    import uvicorn

    # Ensure dist dir is correctly set
    try:
        from config import BACKEND_PORT
        port = BACKEND_PORT
    except ImportError:
        pass

    uvicorn.run(
        'main:app',
        host='127.0.0.1',
        port=port,
        log_level='info',
        reload=False,  # No reload in production
    )


if __name__ == '__main__':
    main()
