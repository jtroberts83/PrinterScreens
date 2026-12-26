const { contextBridge, ipcRenderer } = require('electron');
const call = (name) => (...a) => ipcRenderer.invoke(name, ...a);
contextBridge.exposeInMainWorld('screen_', { state: call('virtual-state'), image: call('virtual-image'), action: call('virtual-action') });
