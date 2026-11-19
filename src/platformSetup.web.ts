import './webAlerts';
import './desktop.css';

if (/iPhone|iPod/.test(navigator.userAgent)) {
 document.documentElement.dataset.mobipartIphone = 'true';
 const cancelZoom = (event: Event) => event.preventDefault();
 document.addEventListener('gesturestart', cancelZoom, {passive:false});
 document.addEventListener('gesturechange', cancelZoom, {passive:false});
}

if(new URLSearchParams(location.search).get('smoke')==='1'){
 (window as Window&{cacheSmoke?:Promise<boolean>}).cacheSmoke=(async()=>{
  const {sealSnapshot,openSnapshot}=await import('./cacheCipher');
  const {readPhoto,writePhoto,releasePhoto}=await import('./photoDisk');
  const body=JSON.stringify({name:'Проверка кеша',products:[{cost:12345}]}),encrypted=await sealSnapshot('smoke-cache',body);
  if(encrypted.includes('12345')||await openSnapshot('smoke-cache',encrypted)!==body)throw Error('Snapshot encryption failed');
  const photo=await writePhoto('smoke-photo',new URL('./favicon.ico',location.href).href);
  const saved=await readPhoto('smoke-photo');if(!saved)throw Error('Persistent photo cache failed');
  const size=(uri:string)=>new Promise<number>((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image.naturalWidth);image.onerror=()=>reject(Error('Cached image failed'));image.src=uri;});
  const first=await size(photo),second=await size(saved);
  releasePhoto(photo);releasePhoto(saved);
  return first>0&&first===second;
 })();
 (window as Window&{sqliteSmoke?:Promise<boolean>}).sqliteSmoke=(async()=>{
  const {openDatabaseAsync}=await import('expo-sqlite');
  const db=await openDatabaseAsync('desktop-smoke.db');
  try{
   await db.execAsync('CREATE TABLE IF NOT EXISTS smoke(id INTEGER PRIMARY KEY,value TEXT)');
   await db.runAsync('INSERT OR REPLACE INTO smoke(id,value) VALUES(?,?)',1,'ready');
   const row=await db.getFirstAsync<{value:string}>('SELECT value FROM smoke WHERE id=?',1);
   return row?.value==='ready';
  }finally{await db.closeAsync();}
 })();
}
