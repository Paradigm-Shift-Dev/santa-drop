// Electron main process: opens the game window and runs the Windows export.
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

let win;
let exporting = false;

// Find a real Node.js binary. (Electron's built-in Node can't be used: electron-builder's
// argument parser detects Electron and misreads its command line.)
function findNode() {
  const candidates = [
    process.env.npm_node_execpath, // set when started with `npm start`
    ...(process.env.PATH || '').split(path.delimiter).map((dir) => path.join(dir, 'node')),
    '/opt/homebrew/bin/node',
    '/usr/local/bin/node',
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#0b1530',
    title: 'Santa Drop',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.setMenuBarVisibility(false);
  // Links (e.g. the GitHub link) open in the normal web browser, not inside the game.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}

// Export is only possible from the source project (not from an exported build).
ipcMain.handle('can-export', () => !app.isPackaged);

ipcMain.handle('export-windows', () => {
  if (app.isPackaged) return { ok: false, error: 'Export is only available when running from source.' };
  if (exporting) return { ok: false, error: 'An export is already running.' };
  exporting = true;

  const send = (line) => win && !win.isDestroyed() && win.webContents.send('export-log', line);
  const node = findNode();
  if (!node) {
    exporting = false;
    return { ok: false, error: 'Node.js was not found. Install it from https://nodejs.org and start the game with `npm start`.' };
  }
  const cli = require.resolve('electron-builder/cli.js');
  send(`Using Node.js at ${node}\n`);
  const child = spawn(node, [cli, '--win', 'portable', '--x64'], {
    cwd: __dirname,
    // electron-builder always uses 7-Zip's maximum level (9), which can stall for 20+ minutes.
    // Level 3 builds in ~3 minutes with a slightly larger .exe.
    env: { ...process.env, FORCE_COLOR: '0', ELECTRON_BUILDER_COMPRESSION_LEVEL: '3' },
  });
  child.stdout.on('data', (d) => send(d.toString()));
  child.stderr.on('data', (d) => send(d.toString()));

  return new Promise((resolve) => {
    child.on('error', (err) => { exporting = false; resolve({ ok: false, error: err.message }); });
    child.on('close', (code) => {
      exporting = false;
      const exe = path.join(__dirname, 'dist', 'SantaDrop.exe');
      if (code === 0 && fs.existsSync(exe)) {
        shell.showItemInFolder(exe);
        resolve({ ok: true, path: exe });
      } else {
        resolve({ ok: false, error: `Build failed (exit code ${code}). See log above.` });
      }
    });
  });
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
