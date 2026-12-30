const { contextBridge, ipcRenderer } = require('electron')

function listen(channel, listener) {
  const handler = (_, value) => listener(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

contextBridge.exposeInMainWorld('shijianDesktop', {
  installLocale: process.argv.find(arg => arg.startsWith('--install-locale='))?.split('=')[1],
  setTheme: theme => ipcRenderer.send('shijian:theme', theme),
  configure: (preferences, language) => ipcRenderer.invoke('shijian:configure', preferences, language),
  runTool: action => ipcRenderer.send('shijian:tool', action),
  getUpdateState: () => ipcRenderer.invoke('shijian:updates'),
  setAutoCheck: enabled => ipcRenderer.invoke('shijian:auto-check', enabled),
  checkForUpdates: () => ipcRenderer.invoke('shijian:check-updates'),
  onUpdateState: callback => listen('shijian:update-state', callback),
  openRelease: () => ipcRenderer.send('shijian:open-release'),
  syncCards: payload => ipcRenderer.send('shijian:cards', payload),
  onCardAction: callback => listen('shijian:card-action', callback),
  syncReminders: (settings, language) => ipcRenderer.invoke('shijian:reminders', settings, language),
  testReminder: () => ipcRenderer.invoke('shijian:reminder-test'),
  onReminderFailed: callback => listen('shijian:reminder-failed', callback),
  onCapture: callback => listen('capture:result', callback),
  onCaptureError: callback => listen('capture:error', callback),
  recognize: language => ipcRenderer.invoke('capture:ocr', language),
  copyImage: () => ipcRenderer.invoke('capture:copy'),
  saveImage: () => ipcRenderer.invoke('capture:save'),
  clearCapture: () => ipcRenderer.send('capture:clear'),
})
