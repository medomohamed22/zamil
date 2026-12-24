"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("approval", {
  onShow: (f) => ipcRenderer.on("approve:show", (_e, d) => f(d)),
  answer: (a) => ipcRenderer.send("approve:answer", a),
});
