// PDF الحر — نسخة ويندوز
const { app, BrowserWindow, Menu, ipcMain, dialog, protocol, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

const WWW = path.join(__dirname, 'app-www');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.pfb': 'application/octet-stream',
  '.bcmap': 'application/octet-stream', '.json': 'application/json', '.pdf': 'application/pdf' };

let win = null;
let incoming = null; // { path, name }

function pdfFromArgs(argv) {
  const f = argv.slice(1).find(a => /\.pdf$/i.test(a) && fs.existsSync(a));
  return f ? { path: path.resolve(f), name: path.basename(f) } : null;
}

if (!app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', (_e, argv) => {
    const f = pdfFromArgs(argv);
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
    if (f && win) { incoming = f; win.webContents.send('incoming'); }
  });
  incoming = pdfFromArgs(process.argv);
}

function createWindow() {
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1366, Math.round(sw * 0.9)),
    height: Math.min(900, Math.round(sh * 0.9)),
    minWidth: 900, minHeight: 600,
    title: 'PDF الحر',
    backgroundColor: '#1a1612',
    icon: path.join(__dirname, 'app-www', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false, spellcheck: false }
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.loadURL('app://local/index.html');
}

function writeTo(file, b64) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(b64, 'base64')); }
function uniquePath(dir, name) {
  let p = path.join(dir, name), i = 2;
  const ext = path.extname(name), base = name.slice(0, -ext.length);
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${i++})${ext}`);
  return p;
}
const safe = n => String(n || 'ملف.pdf').replace(/[\\/:*?"<>|]/g, '_');

ipcMain.on('save-file', (e, name, b64) => {
  try {
    const p = uniquePath(path.join(app.getPath('downloads'), 'PDF الحر'), safe(name));
    writeTo(p, b64); shell.showItemInFolder(p); e.returnValue = 'saved';
  } catch (err) { e.returnValue = ''; }
});
ipcMain.on('save-as', (e, name, b64) => {
  try {
    const p = dialog.showSaveDialogSync(win, { title: 'حفظ باسم', defaultPath: path.join(app.getPath('documents'), safe(name)),
      filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!p) { e.returnValue = true; return; }
    writeTo(p, b64); e.returnValue = true;
  } catch (err) { e.returnValue = false; }
});
ipcMain.on('has-incoming', e => { e.returnValue = !!incoming; });
ipcMain.on('take-incoming', e => {
  if (!incoming) { e.returnValue = '{}'; return; }
  const r = { url: 'app://incoming/file.pdf?t=' + Date.now(), name: incoming.name };
  e.returnValue = JSON.stringify(r);
});

app.whenReady().then(() => {
  protocol.handle('app', async req => {
    const u = new URL(req.url);
    let file;
    if (u.host === 'incoming') { if (!incoming) return new Response('', { status: 404 }); file = incoming.path; }
    else {
      file = path.normalize(path.join(WWW, decodeURIComponent(u.pathname)));
      if (!file.startsWith(WWW)) return new Response('', { status: 403 });
    }
    try {
      const data = await fs.promises.readFile(file);
      return new Response(data, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
    } catch { return new Response('', { status: 404 }); }
  });
  createWindow();
});
app.on('window-all-closed', () => app.quit());
