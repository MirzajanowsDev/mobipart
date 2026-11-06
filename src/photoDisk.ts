import {Directory,File,Paths} from 'expo-file-system';
import {randomUUID} from 'expo-crypto';
const directory=new Directory(Paths.document,'mobipart-product-photo-cache');
const legacyDirectory=new Directory(Paths.cache,'mobipart-product-photo-cache');
export async function readPhoto(key:string){
 const file=new File(directory,key+'.jpg');
 if(file.exists&&file.size>0)return file.uri;
 const legacy=new File(legacyDirectory,key+'.jpg');
 if(legacy.exists&&legacy.size>0){
  directory.create({idempotent:true,intermediates:true});
  if(file.exists)file.delete();legacy.move(file);return file.uri;
 }
 return undefined;
}
export async function writePhoto(key:string,url:string){
 directory.create({idempotent:true,intermediates:true});
 const partial=new File(directory,key+'-'+randomUUID()+'.part'),file=new File(directory,key+'.jpg');
 let moved=false;
 try{
  await File.downloadFileAsync(url,partial);
  if(!partial.size)throw Error('Empty photo');
  if(file.exists)file.delete();partial.move(file);moved=true;
  return file.uri;
 }finally{if(!moved&&partial.exists)partial.delete();}
}
export async function clearPhotos(){if(directory.exists)directory.delete();if(legacyDirectory.exists)legacyDirectory.delete();}
export function releasePhoto(_uri:string){}
