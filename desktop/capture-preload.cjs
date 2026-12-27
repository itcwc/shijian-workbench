const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('selection', {
  onImage: callback => ipcRenderer.once('selection:image', (_event, image) => callback(image)),
  ready: () => ipcRenderer.send('selection:ready'),
  cancel: () => ipcRenderer.send('selection:cancel'),
  crop: rectangle => ipcRenderer.send('selection:crop', rectangle),
})
