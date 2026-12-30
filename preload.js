const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

let win;
function create() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 600,
    backgroundColor: '#2e3440', titleBarStyle: 'hidden', titleBarOverlay: { color: '#1b2129', symbolColor: '#d8dee9', height: 32 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}

ipcMain.handle('save', async (_, { file, name, ext, data, base64 }) => {
  let target = file;
  if (!target) {
    const r = await dialog.showSaveDialog(win, { defaultPath: name, filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : [] });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
    if (ext && !target.toLowerCase().endsWith('.' + ext.toLowerCase())) target += '.' + ext;
  }
  fs.writeFileSync(target, Buffer.from(data, base64 ? 'base64' : 'utf8'));
  return target;
});

ipcMain.handle('open', async (_, file) => {
  let target = file;
  if (!target) {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Drawings', extensions: ['dfc', 'dxf'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    target = r.filePaths[0];
  }
  return { file: target, data: fs.readFileSync(target, 'utf8') };
});

ipcMain.handle('pdf', async (_, { html, name }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: name, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return null;
  const pdfWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await pdfWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const buf = await pdfWin.webContents.printToPDF({ printBackground: true, margins: { marginType: 'none' }, preferCSSPageSize: true });
  pdfWin.close();
  fs.writeFileSync(r.filePath, buf);
  return r.filePath;
});

app.whenReady().then(create);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) create(); });
