import type {Store} from './domain';
import type {BackupFolder} from './browserBackup';

const access={mode:'readwrite'} as const;
const picker=()=>typeof window==='undefined'?undefined:(window as Window&{
 showDirectoryPicker?:(options:{id:string;mode:'readwrite'})=>Promise<BackupFolder['handle']>;
}).showDirectoryPicker;
export const browserBackupSupported=()=>!!picker()&&typeof indexedDB!=='undefined';

async function folderRecord(org:string,record?:BackupFolder):Promise<BackupFolder|undefined>{
 const db=await new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('mobipart-backup-folders',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('folders');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
 try{
  return await new Promise((resolve,reject)=>{
   const transaction=db.transaction('folders',record?'readwrite':'readonly');
   const store=transaction.objectStore('folders');
   const request=record?store.put(record,org):store.get(org);
   transaction.oncomplete=()=>resolve(record??request.result);
   transaction.onabort=()=>reject(transaction.error||Error('Не удалось сохранить настройки папки.'));
  });
 }finally{db.close();}
}

export const readBackupFolder=(org:string)=>folderRecord(org);
export const backupPermission=(folder:BackupFolder,request=false)=>request
 ?folder.handle.requestPermission(access):folder.handle.queryPermission(access);

function withFolderLock<T>(org:string,run:()=>Promise<T>){
 return navigator.locks?navigator.locks.request('mobipart-backup-'+org,run):run();
}

export async function chooseBackupFolder(org:string){
 const show=picker();
 if(!show)throw Error('Выбор папки недоступен.');
 let handle:BackupFolder['handle'];
 try{handle=await show.call(window,{id:'mobipart-backups',...access});}
 catch(error){if(error instanceof DOMException&&error.name==='AbortError')return false;throw error;}
 await withFolderLock(org,()=>folderRecord(org,{handle,selection:crypto.randomUUID()}));
 return true;
}

const queues=new Map<string,Promise<void>>();
export function writeBrowserBackup(org:string,payload:Store,version:string|null,force=false){
 const task=(queues.get(org)??Promise.resolve()).catch(()=>{}).then(()=>withFolderLock(org,async()=>{
  const saved=await readBackupFolder(org);
  if(!saved||await backupPermission(saved)!=='granted'){
   if(force)throw Error('Разрешите запись в выбранную папку.');
   return;
  }
  const now=new Date();
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bishkek',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  if(saved.version&&version&&Date.parse(saved.version)>Date.parse(version))return;
  if(!force&&saved.day===today&&saved.version===version)return;
  const directory=await saved.handle.getDirectoryHandle('CRM-backup-'+org,{create:true});
  const file=await directory.getFileHandle('mobipart-'+today+'.json',{create:true});
  const writer=await file.createWritable();
  try{await writer.write(JSON.stringify(payload,null,2));await writer.close();}
  catch(error){await writer.abort().catch(()=>{});throw error;}
  if((await readBackupFolder(org))?.selection===saved.selection){
   await folderRecord(org,{...saved,at:now.toISOString(),version,day:today});
  }
 }));
 queues.set(org,task);
 const cleanup=()=>{if(queues.get(org)===task)queues.delete(org);};
 void task.then(cleanup,cleanup);
 return task;
}
