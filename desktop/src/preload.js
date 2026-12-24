"use strict";
/** The only door between the Zamil site and this computer. Main checks who asks, every time. */
const { contextBridge, ipcRenderer } = require("electron");

if (process.isMainFrame)
  contextBridge.exposeInMainWorld("zamilDesktop", {
    version: 1,
    folders: () => ipcRenderer.invoke("zamil:folders"),
    choose: () => ipcRenderer.invoke("zamil:choose"),
    close: (path) => ipcRenderer.invoke("zamil:close", String(path)),
    show: (path) => ipcRenderer.invoke("zamil:show", String(path)),
    lang: (l) => ipcRenderer.invoke("zamil:lang", String(l)),
    tool: (name, args) => ipcRenderer.invoke("zamil:tool", String(name), args),
  });
