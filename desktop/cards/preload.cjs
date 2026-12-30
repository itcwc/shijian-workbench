const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('cardWindow', {
  onRender: fn => { ipcRenderer.on('card:render', (_, state) => fn(state)) },
  onFocus: fn => { ipcRenderer.on('card:focus', () => fn()) },
  onError: fn => { ipcRenderer.on('card:error', () => fn()) },
  close: () => ipcRenderer.send('card:action', 'close'),
  pin: () => ipcRenderer.send('card:action', 'pin'),
  toggle: () => ipcRenderer.send('card:action', 'done'),
  edit: () => ipcRenderer.send('card:action', 'edit'),
  save: draft => ipcRenderer.invoke('card:save', draft),
  create: draft => ipcRenderer.send('card:action', 'create', draft),
})
