'use strict';
const { contextBridge } = require('electron');

// A read-only device marker; the site retains its existing navigation and APIs.
contextBridge.exposeInMainWorld('cinegramDesktopMac', true);
