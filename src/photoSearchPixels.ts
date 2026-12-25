import {ImageManipulator,SaveFormat} from 'expo-image-manipulator';
import {File,Paths} from 'expo-file-system';
import {randomUUID} from 'expo-crypto';
import {photoMatchSize,photoSignature} from './photoMatch';

export function releaseSearchPhoto(uri:string){
 try{const file=new File(uri);if(file.exists)file.delete();}catch{/* Temporary image cleanup is best effort. */}
}

export async function describePhoto(uri:string){
 let download:File|undefined,thumbnail:string|undefined;
 let context:ReturnType<typeof ImageManipulator.manipulate>|undefined;
 let image:Awaited<ReturnType<NonNullable<typeof context>['renderAsync']>>|undefined;
 try{
  if(/^https?:\/\//.test(uri)){
   download=new File(Paths.cache,'photo-match-'+randomUUID()+'.jpg');
   await File.downloadFileAsync(uri,download);uri=download.uri;
  }
  context=ImageManipulator.manipulate(uri);
  context.resize({width:photoMatchSize,height:photoMatchSize});
  image=await context.renderAsync();
  const saved=await image.saveAsync({format:SaveFormat.JPEG,compress:.9});
  thumbnail=saved.uri;
  const {decode}=await import('jpeg-js');
  return photoSignature(decode(await new File(thumbnail).bytes(),{useTArray:true}).data);
 }finally{
  image?.release();context?.release();
  if(download)releaseSearchPhoto(download.uri);
  if(thumbnail)releaseSearchPhoto(thumbnail);
 }
}
