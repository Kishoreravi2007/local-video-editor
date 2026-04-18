const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const http = require('http');

let mainWindow = null;
let backendProcess = null;
const BACKEND_PORT = 8420;
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;

// ── Determine paths ──────────────────────────────────────────────
const isProd = app.isPackaged;
const rootDir = isProd
  ? path.join(process.resourcesPath, 'app')
  : path.join(__dirname, '..');

const distDir = path.join(rootDir, 'dist');
const backendDir = path.join(rootDir, 'backend');
const ffmpegDir = backendDir; // ffmpeg.exe lives next to main.py

// ── Backend management ───────────────────────────────────────────
function startBackend() {
  return new Promise((resolve, reject) => {
    // Check if backend is already running
    checkBackend().then(alive => {
      if (alive) { resolve(); return; }

      const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
      const mainPy = path.join(backendDir, 'main.py');

      // Add ffmpeg dir to PATH
      const env = { ...process.env };
      env.PATH = ffmpegDir + path.delimiter + (env.PATH || '');

      console.log(`Starting backend: ${pythonCmd} ${mainPy}`);

      backendProcess = spawn(pythonCmd, [mainPy], {
        cwd: backendDir,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      backendProcess.stdout.on('data', d => console.log('[Backend]', d.toString().trim()));
      backendProcess.stderr.on('data', d => console.error('[Backend]', d.toString().trim()));
      backendProcess.on('error', err => {
        console.error('Failed to start backend:', err.message);
        reject(err);
      });
      backendProcess.on('exit', (code) => {
        console.log(`Backend exited with code ${code}`);
        backendProcess = null;
      });

      // Wait for backend to be ready
      waitForBackend(30000)
        .then(resolve)
        .catch(reject);
    });
  });
}

function checkBackend() {
  return new Promise(resolve => {
    const req = http.get(`${BACKEND_URL}/api/ai/model-status`, res => {
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => { req.destroy(); resolve(false); });
  });
}

function waitForBackend(timeout) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (Date.now() - start > timeout) {
        reject(new Error('Backend startup timeout'));
        return;
      }
      checkBackend().then(alive => {
        if (alive) resolve();
        else setTimeout(check, 500);
      });
    };
    check();
  });
}

function stopBackend() {
  if (backendProcess) {
    console.log('Stopping backend...');
    backendProcess.kill();
    backendProcess = null;
  }
}

// ── Window ───────────────────────────────────────────────────────
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 950,
    minWidth: 1200,
    minHeight: 700,
    title: 'Local Video Editor',
    backgroundColor: '#1a1a2e',
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      webSecurity: false, // allow loading local media files
    },
  });

  // Remove default menu
  mainWindow.setMenuBarVisibility(false);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // In dev, load from Vite; in prod, load from backend
  if (!isProd && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadURL(BACKEND_URL);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ── IPC handlers ─────────────────────────────────────────────────
ipcMain.handle('dialog:openFiles', async () => {
  if (!mainWindow) return [];
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Media Files', extensions: ['mp4', 'mov', 'avi', 'mkv', 'webm', 'mp3', 'wav', 'ogg', 'png', 'jpg', 'jpeg', 'gif'] },
    ],
  });
  return result.filePaths;
});

ipcMain.handle('dialog:saveFile', async (_event, defaultName) => {
  if (!mainWindow) return null;
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: defaultName || 'export.mp4',
    filters: [{ name: 'MP4 Video', extensions: ['mp4'] }],
  });
  return result.filePath;
});

// ── App lifecycle ────────────────────────────────────────────────
app.whenReady().then(async () => {
  try {
    await startBackend();
    createWindow();
  } catch (err) {
    console.error('Startup failed:', err);
    dialog.showErrorBox(
      'Startup Error',
      `Could not start the backend server.\n\nMake sure Python is installed and accessible.\n\nError: ${err.message}`
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
  stopBackend();
  app.quit();
});

app.on('before-quit', () => {
  stopBackend();
});
