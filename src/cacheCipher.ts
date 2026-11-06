import {AESEncryptionKey,AESSealedData,aesEncryptAsync,aesDecryptAsync} from 'expo-crypto';
import {getCacheKey,setCacheKey} from './cacheKey';
const opening=new Map<string,Promise<AESEncryptionKey|null>>();
async function keyFor(user:string,create:boolean){
 const name='mobipart_snapshot_key_'+user;
 let pending=opening.get(name);
 if(!pending){
  pending=(async()=>{
   const saved=await getCacheKey(name);
   if(saved)return AESEncryptionKey.import(saved,'hex');
   if(!create)return null;
   const key=await AESEncryptionKey.generate();await setCacheKey(name,await key.encoded('hex'));return key;
  })();opening.set(name,pending);
 }
 try{return await pending;}finally{if(opening.get(name)===pending)opening.delete(name);}
}
export async function sealSnapshot(user:string,body:string){
 const key=await keyFor(user,true);if(!key)throw Error('Cache key unavailable');
 return (await aesEncryptAsync(new TextEncoder().encode(body),key)).combined('base64');
}
export async function openSnapshot(user:string,body:string){
 const key=await keyFor(user,false);if(!key)return null;
 return new TextDecoder().decode(await aesDecryptAsync(AESSealedData.fromCombined(body),key));
}
