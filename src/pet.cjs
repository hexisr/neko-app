// 猫 · 桌面悬浮头像（原型，CJS 入口）
const { app, BrowserWindow, Tray, Menu, ipcMain, shell, screen, nativeImage } = require('electron');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ICON = path.join(ROOT, 'assets', 'cat.ico');
const PANEL_URL = process.env.NEKO_PANEL_URL || 'http://127.0.0.1:39301/';
const SIZE = 150;

let win = null;
let tray = null;
let quitting = false;

function createWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  const x = area.x + area.width - SIZE - 28;
  const y = area.y + area.height - SIZE - 28;
  win = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    x,
    y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    focusable: true,
    show: false,
    icon: ICON,
    webPreferences: {
      preload: path.join(__dirname, 'pet-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile(path.join(__dirname, 'pet.html'));
  win.once('ready-to-show', () => win.show());
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
}

function showWindow() {
  if (!win) createWindow();
  else {
    win.show();
    win.setAlwaysOnTop(true, 'screen-saver');
  }
}

function openPanel() {
  shell.openExternal(PANEL_URL).catch(() => {});
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.neko.pet');
  createWindow();
  const trayImage = nativeImage.createFromPath(ICON);
  tray = new Tray(trayImage);
  tray.setToolTip('猫');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开面板', click: openPanel },
    { label: '显示头像', click: showWindow },
    { type: 'separator' },
    { label: '退出', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', () => { if (win && win.isVisible()) win.hide(); else showWindow(); });
  tray.on('double-click', showWindow);
});

app.on('window-all-closed', (e) => { if (e && e.preventDefault) e.preventDefault(); });
app.on('before-quit', () => { quitting = true; });

ipcMain.on('pet:drag', (_e, { dx, dy }) => {
  if (!win) return;
  const [x, y] = win.getPosition();
  win.setPosition(Math.round(x + dx), Math.round(y + dy));
});
ipcMain.on('pet:open', openPanel);
ipcMain.on('pet:hide', () => { if (win) win.hide(); });
ipcMain.on('pet:quit', () => { quitting = true; app.quit(); });
ipcMain.handle('pet:pos', () => (win ? win.getPosition() : [0, 0]));
