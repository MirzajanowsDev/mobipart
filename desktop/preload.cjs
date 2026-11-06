const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('storeDesktop',{
 storageGet:key=>ipcRenderer.invoke('storage:get',key),
 storageSet:(key,value)=>ipcRenderer.invoke('storage:set',key,value),
 storageRemove:key=>ipcRenderer.invoke('storage:remove',key),
 document:options=>ipcRenderer.invoke('document',options),
 backupChoose:org=>ipcRenderer.invoke('backup:choose',org),
 backupStatus:org=>ipcRenderer.invoke('backup:status',org),
 backupWrite:(org,payload)=>ipcRenderer.invoke('backup:write',org,payload),
 backupExport:org=>ipcRenderer.invoke('backup:export',org),
 notify:(title,body)=>ipcRenderer.send('notify',title,body),
});
