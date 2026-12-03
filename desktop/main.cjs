const {app,BrowserWindow,protocol,net,ipcMain,dialog,safeStorage,Notification,session,Menu}=require('electron');
const fs=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {createBackup,exportLatest}=require('./localBackup.cjs');
const branchMode=require('./package.json').branchMode||'combined';
app.setPath('userData',path.join(app.getPath('appData'),'mobipart-crm'+(branchMode==='combined'?'':'-'+branchMode)));
const smoke=process.argv.includes('--smoke-test');
const smokeOutput=process.env.STORE_CRM_SMOKE_DIR||path.resolve(__dirname,'../release');
if(smoke)app.setPath('userData',path.join(smokeOutput,'desktop-smoke-profile'));
protocol.registerSchemesAsPrivileged([{scheme:'crm',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,allowServiceWorkers:true}}]);
let mainWindow;
if(!app.requestSingleInstanceLock()){app.quit();process.exit(0);}
app.on('second-instance',()=>{if(mainWindow){if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus();}});
const webRoot=app.isPackaged?path.join(process.resourcesPath,'web'):path.resolve(__dirname,'../dist-web');
const ownURL=url=>url.startsWith('crm://app/');
function authorized(event){if(!mainWindow||event.sender!==mainWindow.webContents||!ownURL(event.senderFrame?.url||''))throw Error('Access denied');}
function storageKey(key){if(typeof key!=='string'||!/^[a-zA-Z0-9_-]{1,160}$/.test(key))throw Error('Invalid storage key');return key;}
const secureFile=()=>path.join(app.getPath('userData'),'session-secure.json');
async function readSecure(){try{return JSON.parse(await fs.readFile(secureFile(),'utf8'));}catch(e){if(e.code==='ENOENT')return {};throw e;}}
async function writeSecure(data){await fs.mkdir(app.getPath('userData'),{recursive:true});await fs.writeFile(secureFile()+'.tmp',JSON.stringify(data));await fs.rename(secureFile()+'.tmp',secureFile());}
let storageQueue=Promise.resolve();
function changeSecure(task){const next=storageQueue.then(task);storageQueue=next.catch(()=>{});return next;}
let backupQueue=Promise.resolve();
const backupStates=new Map();
function backupKey(org){if(typeof org!=='string'||!/^[a-f0-9-]{36}$/i.test(org))throw Error('Некорректный магазин');return 'backup_path_'+org;}
async function backupPath(org){await storageQueue;const item=(await readSecure())[backupKey(org)];return item?safeStorage.decryptString(Buffer.from(item,'base64')):null;}
async function documentWindow(html){
 if(typeof html!=='string'||Buffer.byteLength(html)>24*1024*1024)throw Error('Document too large');
 const win=new BrowserWindow({show:false,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,javascript:false,partition:'document-'+Date.now()}});
 win.webContents.session.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!details.url.startsWith('data:')&&!details.url.startsWith('about:')}));
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));return win;
}
async function renderPDF(html){const win=await documentWindow(html);try{return await win.webContents.printToPDF({pageSize:'A4',printBackground:true,preferCSSPageSize:true});}finally{win.destroy();}}
app.whenReady().then(async()=>{
 protocol.handle('crm',async request=>{
  const url=new URL(request.url);if(url.host!=='app')return new Response('Not found',{status:404});
  const relative=decodeURIComponent(url.pathname).replace(/^\/+/,''),target=path.resolve(webRoot,relative||'index.html');
  if(target!==webRoot&&!target.startsWith(webRoot+path.sep))return new Response('Not found',{status:404});
  const response=await net.fetch(pathToFileURL(target).toString());
  const headers=new Headers(response.headers);headers.set('Cross-Origin-Opener-Policy','same-origin');headers.set('Cross-Origin-Embedder-Policy','credentialless');
  headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: https://zgeltaghwswpquyxlpcu.supabase.co wss://zgeltaghwswpquyxlpcu.supabase.co https://sgqumdslrfwnenqdgfyh.supabase.co wss://sgqumdslrfwnenqdgfyh.supabase.co; img-src 'self' data: blob: https://zgeltaghwswpquyxlpcu.supabase.co https://sgqumdslrfwnenqdgfyh.supabase.co; font-src 'self' data:; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'");
  return new Response(response.body,{status:response.status,headers});
 });
 session.defaultSession.setPermissionRequestHandler((contents,permission,callback)=>callback(contents===mainWindow?.webContents&&ownURL(contents.getURL())&&['media','notifications'].includes(permission)));
 ipcMain.handle('storage:get',async(event,key)=>{authorized(event);key=storageKey(key);await storageQueue;const data=await readSecure();return data[key]?safeStorage.decryptString(Buffer.from(data[key],'base64')):null;});
 ipcMain.handle('storage:set',(event,key,value)=>{authorized(event);key=storageKey(key);if(typeof value!=='string'||value.length>1000000)throw Error('Invalid storage value');return changeSecure(async()=>{if(!safeStorage.isEncryptionAvailable())throw Error('Windows secure storage unavailable');const data=await readSecure();data[key]=safeStorage.encryptString(value).toString('base64');await writeSecure(data);});});
 ipcMain.handle('storage:remove',(event,key)=>{authorized(event);key=storageKey(key);return changeSecure(async()=>{const data=await readSecure();delete data[key];await writeSecure(data);});});
 ipcMain.handle('backup:choose',async(event,org)=>{authorized(event);const key=backupKey(org);const result=await dialog.showOpenDialog(mainWindow,{title:'Папка для резервных копий CRM',properties:['openDirectory','createDirectory']});if(result.canceled||!result.filePaths[0])return null;const folder=result.filePaths[0];await changeSecure(async()=>{if(!safeStorage.isEncryptionAvailable())throw Error('Защищённое хранилище недоступно');const data=await readSecure();data[key]=safeStorage.encryptString(folder).toString('base64');await writeSecure(data);});backupStates.delete(org);return folder;});
 ipcMain.handle('backup:status',async(event,org)=>{authorized(event);return {path:await backupPath(org),error:backupStates.get(org)?.error||null,at:backupStates.get(org)?.at||null};});
 ipcMain.handle('backup:write',(event,org,payload)=>{authorized(event);backupKey(org);const task=backupQueue.then(async()=>{const folder=await backupPath(org);if(!folder)return;try{const result=await createBackup(folder,org,payload);backupStates.set(org,{at:result.at,error:null});}catch(error){backupStates.set(org,{error:String(error.message||error)});throw error;}});backupQueue=task.catch(()=>{});return task;});
 ipcMain.handle('backup:export',async(event,org)=>{authorized(event);await backupQueue;const folder=await backupPath(org);if(!folder)throw Error('Сначала выберите папку');const payload=await exportLatest(folder,org);const result=await dialog.showSaveDialog(mainWindow,{title:'Сохранить полную копию CRM',defaultPath:'crm-backup.json',filters:[{name:'JSON',extensions:['json']}]});if(result.canceled||!result.filePath)return false;await fs.writeFile(result.filePath,JSON.stringify(payload,null,2),{encoding:'utf8',flag:'wx'});return true;});
 ipcMain.handle('document',async(event,options)=>{
  authorized(event);if(!options||!['print','save'].includes(options.mode)||!['a4','thermal58','thermal80','label'].includes(options.format||'a4')||(options.mode==='save'&&options.format&&!['a4','label'].includes(options.format)))throw Error('Invalid document request');
  const label=options.format==='label'?options.labelSize:null;
  if(options.format==='label'&&(!label||!Number.isFinite(label.width)||!Number.isFinite(label.height)||label.width<20||label.width>82||label.height<15||label.height>200))throw Error('Invalid label size');
  if(options.mode==='save'){
   const name=String(options.name||'document.pdf').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,180);
   const result=await dialog.showSaveDialog(mainWindow,{defaultPath:name,filters:[{name:'PDF',extensions:['pdf']}]});if(result.canceled||!result.filePath)return;
   await fs.writeFile(result.filePath,await renderPDF(options.html));
  }else{
   const win=await documentWindow(options.html);
   try{await new Promise((resolve,reject)=>win.webContents.print({silent:false,printBackground:true,...(label?{pageSize:{width:Math.round(label.width*1000),height:Math.round(label.height*1000)},margins:{marginType:'none'},scaleFactor:100}:((options.format||'a4')==='a4'?{pageSize:'A4'}:{}))},(success,reason)=>success||/cancel/i.test(reason)?resolve():reject(Error(reason))));}finally{win.destroy();}
  }
 });
 ipcMain.on('notify',(event,title,body)=>{authorized(event);if(Notification.isSupported())new Notification({title:String(title).slice(0,180),body:String(body).slice(0,500)}).show();});
 mainWindow=new BrowserWindow({title:'Mobipart',width:1180,height:860,minWidth:600,minHeight:600,show:false,backgroundColor:'#F3F2ED',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 mainWindow.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 mainWindow.webContents.on('will-navigate',(event,url)=>{if(!ownURL(url))event.preventDefault();});
 Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'Приложение',submenu:[{role:'reload',label:'Обновить'},{role:'quit',label:'Выход'}]},{label:'Правка',submenu:[{role:'copy',label:'Копировать'},{role:'paste',label:'Вставить'},{role:'selectAll',label:'Выбрать всё'}]}]));
 if(!smoke)mainWindow.once('ready-to-show',()=>mainWindow.show());
 await mainWindow.loadURL('crm://app/index.html'+(smoke?'?smoke=1':''));
 if(smoke){
  try{
   for(let i=0;i<30;i++){if(await mainWindow.webContents.executeJavaScript("document.body.innerText.includes('Вход в магазин')"))break;await new Promise(resolve=>setTimeout(resolve,500));}
   const state=await mainWindow.webContents.executeJavaScript("({login:document.body.innerText.includes('Вход в магазин'),isolated:crossOriginIsolated,bridge:!!window.storeDesktop,node:typeof require})");
   if(!state.login||!state.isolated||!state.bridge||state.node!=='undefined')throw Error('Desktop startup failed: '+JSON.stringify(state));
   const photoBlob=await mainWindow.webContents.executeJavaScript("(async()=>{const url=URL.createObjectURL(new Blob(['photo'],{type:'image/jpeg'}));try{return await (await fetch(url)).text()==='photo';}finally{URL.revokeObjectURL(url);}})()");
   if(!photoBlob)throw Error('Desktop photo read failed');
   const sqlite=await mainWindow.webContents.executeJavaScript('window.sqliteSmoke');
   if(!sqlite)throw Error('Desktop SQLite failed');
   const storage=await mainWindow.webContents.executeJavaScript("(async()=>{await storeDesktop.storageSet('smoke','test');const value=await storeDesktop.storageGet('smoke');await storeDesktop.storageRemove('smoke');return value==='test';})()");
   if(!storage)throw Error('Encrypted storage failed');
   const cache=await mainWindow.webContents.executeJavaScript('window.cacheSmoke');
   if(!cache)throw Error('Persistent cache failed');
   const output=smokeOutput;await fs.mkdir(output,{recursive:true});
   mainWindow.webContents.setBackgroundThrottling(false);
   await mainWindow.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
   await fs.writeFile(path.join(output,'desktop-smoke.png'),(await mainWindow.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG());
   const pdf=await renderPDF('<!doctype html><html><meta charset="utf-8"><body><h1>Проверка A4</h1><p>Продавец: seller@example.com</p><p>+996 550 444 406</p></body></html>');
   if(pdf.subarray(0,4).toString()!=='%PDF')throw Error('PDF generation failed');
   await fs.writeFile(path.join(output,'desktop-smoke.pdf'),pdf);
   await fs.writeFile(path.join(output,'desktop-smoke.json'),JSON.stringify({...state,sqlite,encryptedStorage:storage,persistentCache:cache,pdf:true}));app.exit(0);
  }catch(error){await fs.mkdir(smokeOutput,{recursive:true});await fs.writeFile(path.join(smokeOutput,'desktop-smoke-error.txt'),String(error.stack));app.exit(1);}
 }
}).catch(error=>{console.error(error);app.exit(1);});
app.on('window-all-closed',()=>app.quit());
