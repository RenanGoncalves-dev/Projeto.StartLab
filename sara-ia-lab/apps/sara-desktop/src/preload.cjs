const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('saraApi', {
  conversar: (texto) => ipcRenderer.invoke('sara:conversar', texto),
  obterEstado: () => ipcRenderer.invoke('sara:estado'),
  aprender: (frase, intentId) => ipcRenderer.invoke('sara:aprender', { frase, intentId }),
  falarNeural: (texto, voz) => ipcRenderer.invoke('sara:falar-neural', { texto, voz }),
  falarSistema: (texto) => ipcRenderer.invoke('sara:falar-sistema', texto),
});
