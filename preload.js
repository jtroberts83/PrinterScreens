const { contextBridge, ipcRenderer } = require('electron');
const call = (name) => (...a) => ipcRenderer.invoke(name, ...a);
contextBridge.exposeInMainWorld('app', {
  state: call('state'), testPrinter: call('test-printer'), savePrinter: call('save-printer'), removePrinter: call('remove-printer'),
  setUnit: call('set-unit'), screenSetup: call('screen-setup'), firmware: call('firmware'), setStartup: call('set-startup'), movePort: call('move-port'), openVirtual: call('open-virtual'), setPages: call('set-pages'), updateScreen: call('update-screen'), wifiNetworks: call('wifi-networks'), allowFirewall: call('allow-firewall'),
  onPorts: (f) => ipcRenderer.on('ports', (_e, list) => f(list)), pickPort: (id) => ipcRenderer.send('pick-port', id),
});
