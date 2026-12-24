const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const PORT = 18420;
const HOST = '127.0.0.1';
const URL = `http://${HOST}:${PORT}/`;
const ROOT_DIR = path.resolve(__dirname, '..');

let mainWindow = null;
let serverProc = null;

function checkHealth() {
  return new Promise((resolve) => {
    const req = http.get(
      { hostname: HOST, port: PORT, path: '/api/health', timeout: 800 },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureServer() {
  if (await checkHealth()) return;

  serverProc = spawn('node', [path.join(ROOT_DIR, 'server', 'index.mjs')], {
    cwd: ROOT_DIR,
    env: { ...process.env, FOLIO_HOST: '0.0.0.0' },
    windowsHide: true,
    stdio: 'ignore',
  });

  for (let i = 0; i < 40; i++) {
    if (await checkHealth()) return;
    await new Promise((r) => setTimeout(r, 250));
  }
}

function getOverlayColors(theme) {
  const dark = theme === 'dark';
  return {
    bg: dark ? '#171c20' : '#f2f7f8',
    symbol: dark ? '#e8edef' : '#363e43',
  };
}

function createWindow() {
  const colors = getOverlayColors('light');
  mainWindow = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 960,
    minHeight: 620,
    title: 'Folio',
    icon: path.join(ROOT_DIR, 'public', 'folio-jelly-128.png'),
    backgroundColor: colors.bg,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#00000000',
      symbolColor: colors.symbol,
      height: 38,
    },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.loadURL(URL);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  ipcMain.on('folio:theme', (_event, theme) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const colors = getOverlayColors(theme);
    try {
      mainWindow.setBackgroundColor(colors.bg);
      if (typeof mainWindow.setTitleBarOverlay === 'function') {
        mainWindow.setTitleBarOverlay({
          color: '#00000000',
          symbolColor: colors.symbol,
          height: 38,
        });
      }
    } catch {
      // Ignore on unsupported platforms
    }
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    await ensureServer();
    createWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill();
      serverProc = null;
    }
  });
}
