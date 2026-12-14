// Gleiche Schnittstelle wie im GTK-Fenster: window.webkit.messageHandlers.conpostZoom.postMessage(prozent)
// (die Oberfläche meldet darüber die Ansichtsgröße, siehe public/js/zoom.js)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('webkit', {
  messageHandlers: {
    conpostZoom: { postMessage: (percent) => ipcRenderer.send('conpost:zoom', Number(percent)) },
  },
});
