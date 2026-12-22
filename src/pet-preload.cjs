const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petApi', {
  dragBy: (dx, dy) => ipcRenderer.send('pet:drag', { dx, dy }),
  openPanel: () => ipcRenderer.send('pet:open'),
  hide: () => ipcRenderer.send('pet:hide'),
  quit: () => ipcRenderer.send('pet:quit'),
  getPos: () => ipcRenderer.invoke('pet:pos'),
});
