import {digestStringAsync,CryptoDigestAlgorithm} from 'expo-crypto';
import {supabase} from './supabase';
import {readPhoto,writePhoto,clearPhotos,releasePhoto} from './photoDisk';
type CachedPhoto={uri:string;expires:number;users:number};
const ready=new Map<string,CachedPhoto>(),pending=new Map<string,Promise<CachedPhoto>>();
let generation=0;
function acquire(key:string,photo:CachedPhoto){
 photo.users++;let released=false;
 return {uri:photo.uri,release:()=>{if(released)return;released=true;if(--photo.users===0){if(ready.get(key)===photo)ready.delete(key);releasePhoto(photo.uri);}}};
}
export async function localProductPhoto(uri:string,accountId:string):Promise<{uri:string;release:()=>void}>{
 if(/^(data:image\/|blob:|file:\/\/)/i.test(uri))return {uri,release:()=>{}};
 if(!uri.startsWith('storage://'))throw Error('Фото недоступно локально');
 const started=generation;
 const key=await digestStringAsync(CryptoDigestAlgorithm.SHA256,accountId+':'+uri);
 if(started!==generation)throw Error('Фото недоступно локально');
 const saved=ready.get(key);
 if(saved?.expires===Infinity)return acquire(key,saved);
 const local=await readPhoto(key);
 if(!local)throw Error('Фото недоступно локально');
 if(started!==generation){releasePhoto(local);throw Error('Фото недоступно локально');}
 let released=false;
 return {uri:local,release:()=>{if(!released){released=true;releasePhoto(local);}}};
}

export async function cachedProductPhoto(uri:string):Promise<{uri:string;release:()=>void}>{
 if(!uri.startsWith('storage://'))return {uri,release:()=>{}};
 const {data:{session}}=await supabase.auth.getSession();if(!session)throw Error('Войдите в аккаунт');
 const user=session.user.id,key=await digestStringAsync(CryptoDigestAlgorithm.SHA256,user+':'+uri);
 const saved=ready.get(key);if(saved&&saved.expires>Date.now())return acquire(key,saved);
 let task=pending.get(key);
 if(!task){
  const started=generation;
  task=(async()=>{
   let local:string|undefined;try{local=await readPhoto(key);}catch{/* A cache miss must still allow downloading the photo. */}
   let expires=Infinity;
   if(!local){
    const {data,error}=await supabase.storage.from('product-photos').createSignedUrl(uri.slice(10),300);
    if(error||!data?.signedUrl)throw error||Error('Фото недоступно');
    try{local=await writePhoto(key,data.signedUrl);}catch{local=data.signedUrl;expires=Date.now()+240000;}
   }
   if(started!==generation||(await supabase.auth.getSession()).data.session?.user.id!==user)throw Error('Аккаунт изменился');
   const photo={uri:local,expires,users:0};ready.set(key,photo);return photo;
  })();pending.set(key,task);
 }
 try{return acquire(key,await task);}finally{if(pending.get(key)===task)pending.delete(key);}
}
export async function clearPhotoCache(){generation++;ready.clear();pending.clear();try{await clearPhotos();}catch{}}
