// جسر سطح المكتب: يحاكي واجهة SahlAndroid التي يستعملها التطبيق
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('SahlAndroid', {
  saveFile: (name, b64, mime) => ipcRenderer.sendSync('save-file', name, b64),
  shareFile: (name, b64, mime) => ipcRenderer.sendSync('save-as', name, b64),
  hasIncoming: () => ipcRenderer.sendSync('has-incoming'),
  takeIncoming: () => ipcRenderer.sendSync('take-incoming'),
});
ipcRenderer.on('incoming', () => { try { window.sahlIncoming && window.sahlIncoming(); } catch (e) {} });
