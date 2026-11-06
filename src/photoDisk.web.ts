type PhotoRecord={key:string;blob:Blob;at:number};
let opening:Promise<IDBDatabase>|undefined;
const urls=new Set<string>();
function db(){
 if(!opening)opening=new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('mobipart-product-photo-cache',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('photos',{keyPath:'key'});
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 }).catch(error=>{opening=undefined;throw error;});
 return opening;
}
function objectURL(blob:Blob){const url=URL.createObjectURL(blob);urls.add(url);return url;}
export function releasePhoto(uri:string){if(urls.delete(uri))URL.revokeObjectURL(uri);}
export async function readPhoto(key:string){
 const database=await db();
 const row=await new Promise<PhotoRecord|undefined>((resolve,reject)=>{const request=database.transaction('photos').objectStore('photos').get(key);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
 return row?.blob.size?objectURL(row.blob):undefined;
}
export async function writePhoto(key:string,url:string){
 const response=await fetch(url);if(!response.ok)throw Error('Photo download failed');
 const blob=await response.blob();if(!blob.size)throw Error('Empty photo');
 const database=await db();
 await new Promise<void>((resolve,reject)=>{
  const transaction=database.transaction('photos','readwrite'),store=transaction.objectStore('photos');
  store.put({key,blob,at:Date.now()} satisfies PhotoRecord);
  transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);
 });
 return objectURL(blob);
}
export async function clearPhotos(){
 for(const url of urls)URL.revokeObjectURL(url);urls.clear();
 const database=await db();await new Promise<void>((resolve,reject)=>{const transaction=database.transaction('photos','readwrite');transaction.objectStore('photos').clear();transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);});
}
