const { ipcRenderer, contextBridge } = require("electron");
contextBridge.exposeInMainWorld("ink", {
  control: (action, value) => ipcRenderer.send("ink:control", action, value),
  listen: callback => {
    for (const key of ["init","active","keep","protected","clear","command","obstacles","notice"]) {
      ipcRenderer.on("ink:" + key, (_, value) => callback(key, value));
    }
  },
});
