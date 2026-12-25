import {photoMatchSize,photoSignature} from './photoMatch';

export async function describePhoto(uri:string){
 const response=await fetch(uri);
 if(!response.ok)throw Error('Фото недоступно');
 const bitmap=await createImageBitmap(await response.blob());
 try{
  const canvas=document.createElement('canvas');
  canvas.width=photoMatchSize;canvas.height=photoMatchSize;
  const context=canvas.getContext('2d');
  if(!context)throw Error('Не удалось обработать фото');
  context.fillStyle='#fff';context.fillRect(0,0,photoMatchSize,photoMatchSize);
  context.drawImage(bitmap,0,0,photoMatchSize,photoMatchSize);
  return photoSignature(context.getImageData(0,0,photoMatchSize,photoMatchSize).data);
 }finally{bitmap.close();}
}
export function releaseSearchPhoto(_uri:string){}
