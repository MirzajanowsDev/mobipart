import * as ImagePicker from 'expo-image-picker';
import type {ImportPhoto} from './productImport';
import {photoMaxSide,photoInputLimit,photoTargetBytes,photoPreferredQuality,photoCompactQuality} from './photoCompression';

function asDataUrl(blob:Blob):Promise<string>{
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(Error('Не удалось прочитать фото.'));
  reader.onerror=()=>reject(Error('Не удалось прочитать фото.'));
  reader.onabort=()=>reject(Error('Чтение фото отменено.'));
  reader.readAsDataURL(blob);
 });
}
function encodePhoto(canvas:HTMLCanvasElement,quality:number):Promise<Blob>{
 return new Promise((resolve,reject)=>{
  canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Не удалось подготовить фото.')),'image/jpeg',quality);
 });
}
export async function prepareProductPhoto(blob:Blob):Promise<Blob>{
 if(!blob.size||blob.size>photoInputLimit)throw Error('Выберите фотографию размером до 10 МБ.');
 const bitmap=await createImageBitmap(blob);
 try{
  const longSide=Math.max(bitmap.width,bitmap.height);
  const keepOriginal=blob.type==='image/jpeg'&&longSide<=photoMaxSide;
  if(keepOriginal&&blob.size<=photoTargetBytes)return blob;
  const scale=Math.min(1,photoMaxSide/longSide);
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext('2d',{alpha:false});
  if(!context)throw Error('Не удалось подготовить фото.');
  context.fillStyle='#fff';
  context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(bitmap,0,0,canvas.width,canvas.height);
  let prepared=await encodePhoto(canvas,photoPreferredQuality);
  if(prepared.size>photoTargetBytes){
   const compact=await encodePhoto(canvas,photoCompactQuality).catch(()=>undefined);
   if(compact&&compact.size<prepared.size)prepared=compact;
  }
  return keepOriginal&&blob.size<=prepared.size?blob:prepared;
 }finally{bitmap.close();}
}
export async function prepareImportedProductPhoto(photo:ImportPhoto):Promise<string>{
 const bytes=new Uint8Array(photo.bytes);
 return asDataUrl(await prepareProductPhoto(new Blob([bytes],{type:'image/'+photo.extension})));
}
export async function pickPhoto(camera:boolean):Promise<string|undefined>{
 const options:ImagePicker.ImagePickerOptions={mediaTypes:['images'],allowsMultipleSelection:false,quality:1,cameraType:ImagePicker.CameraType.back};
 const result=await(camera?ImagePicker.launchCameraAsync(options):ImagePicker.launchImageLibraryAsync(options));
 if(result.canceled||!result.assets[0])return;
 const response=await fetch(result.assets[0].uri);
 if(!response.ok)throw Error('Не удалось прочитать фото.');
 return asDataUrl(await prepareProductPhoto(await response.blob()));
}
export const persistPhoto=(uri:string)=>uri;
export function removePhoto(_uri?:string){}
