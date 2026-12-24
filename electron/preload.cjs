const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('folioDesktop', {
  isElectron: true,
  setTheme: (theme) => ipcRenderer.send('folio:theme', theme === 'dark' ? 'dark' : 'light'),
});
