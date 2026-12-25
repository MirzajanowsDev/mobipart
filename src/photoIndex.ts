import {openDatabaseAsync,type SQLiteDatabase} from 'expo-sqlite';
import type {Product} from './domain';
import {localProductPhoto} from './photoCache';
import {decodePhotoSignature,encodePhotoSignature,type PhotoSignature} from './photoMatch';
import {describePhoto} from './photoSearchPixels';

let opening:Promise<SQLiteDatabase>|undefined;
function database(){
 return opening??=(async()=>{
  const db=await openDatabaseAsync('mobipart-photo-index.db');
  try{
   await db.execAsync('CREATE TABLE IF NOT EXISTS photo_signature_v1(scope TEXT NOT NULL, uri TEXT NOT NULL, signature BLOB NOT NULL, indexedAt INTEGER NOT NULL, PRIMARY KEY(scope,uri));');
   await db.runAsync('DELETE FROM photo_signature_v1 WHERE indexedAt < ?',Date.now()-90*86400000);
   return db;
  }catch(error){await db.closeAsync().catch(()=>{});throw error;}
 })().catch(error=>{opening=undefined;throw error;});
}

export function createPhotoIndex(accountId:string,branchId?:string){
 const scope=accountId+':'+branchId;
 const entries=new Map<string,PhotoSignature>();
 const pending=new Map<string,Promise<PhotoSignature>>();
 let loading:Promise<void>|undefined;
 function load(){
  return loading??=(async()=>{
   const db=await database();
   const rows=await db.getAllAsync<{uri:string;signature:Uint8Array}>('SELECT uri, signature FROM photo_signature_v1 WHERE scope = ?',scope);
   for(const {uri,signature} of rows){
    const value=decodePhotoSignature(signature);
    if(value)entries.set(uri,value);
   }
  })().catch(()=>{});
 }

 async function get(uri:string){
  await load();
  const saved=entries.get(uri);if(saved)return saved;
  let task=pending.get(uri);
  if(!task){
   task=(async()=>{
    const source=await localProductPhoto(uri,accountId);
    let signature:PhotoSignature;
    try{signature=await describePhoto(source.uri);}finally{source.release();}
    entries.set(uri,signature);
    // Uploaded photos have immutable versioned paths. Draft and external URIs are memory-only.
    if(uri.startsWith('storage://'))void database().then(db=>db.runAsync(
     'INSERT OR REPLACE INTO photo_signature_v1(scope,uri,signature,indexedAt) VALUES (?,?,?,?)',
     scope,uri,encodePhotoSignature(signature),Date.now(),
    )).catch(()=>{});
    return signature;
   })().finally(()=>pending.delete(uri));
   pending.set(uri,task);
  }
  return task;
 }

 async function prewarm(products:Product[],signal:AbortSignal){
  await load();
  if(signal.aborted)return;
  const candidates=Array.from(new Set(products.flatMap(product=>product.photoUri?[product.photoUri]:[])))
   .filter(uri=>!entries.has(uri)).slice(0,24);
  let cursor=0;
  async function worker(){
   while(!signal.aborted&&cursor<candidates.length){
    await get(candidates[cursor++]).catch(()=>{});
   }
  }
  await Promise.all(Array.from({length:Math.min(3,candidates.length)},worker));
 }
 return {entries,load,get,prewarm};
}
export type PhotoIndex=ReturnType<typeof createPhotoIndex>;
