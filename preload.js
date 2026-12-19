// Exposes a tiny, safe API to the game page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('santa', {
  canExport: () => ipcRenderer.invoke('can-export'),
  exportWindows: () => ipcRenderer.invoke('export-windows'),
  onExportLog: (cb) => ipcRenderer.on('export-log', (_e, line) => cb(line)),
});
