const { app, BrowserWindow, session, shell } = require('electron');
const path = require('path');

let packagedAppUrl = '';
try { packagedAppUrl = require('./app-config.json').url || ''; } catch (_) {}
const APP_ORIGIN = (process.env.FINECAST_APP_URL || packagedAppUrl || '').trim();
const SINGLE_INSTANCE = app.requestSingleInstanceLock();

if (!SINGLE_INSTANCE) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    title: 'FineCast Studios',
    backgroundColor: '#0B0C0E',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'public', 'pwa-512x512.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Allow studio camera, microphone, screen share, and notification permissions
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = new Set([
      'media',
      'mediaKeySystem',
      'display-capture',
      'fullscreen',
      'notifications',
      'clipboard-read',
      'clipboard-sanitized-write',
    ]);
    callback(allowed.has(permission));
  });

  // Open external links (Facebook, Privacy Policy, WhatsApp, Support) in system Chrome
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (APP_ORIGIN && /^https?:\/\//i.test(APP_ORIGIN)) {
    void mainWindow.loadURL(`${APP_ORIGIN.replace(/\/+$/, '')}/?mode=app`);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
      query: { mode: 'app' },
    });
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.finecaststudios.desktop');
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
