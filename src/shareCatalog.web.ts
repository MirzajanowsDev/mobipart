import type {Product} from './domain';
import {catalogHTML,prepareCatalogPhotos,selectCatalogProducts,type CatalogExportOptions} from './catalog';
import {catalogExcel,catalogExcelMime} from './catalogExcel';
import {cachedProductPhoto} from './photoCache';
import {role} from './repository';
import {outputDocument} from './printReceipt';

async function embeddedPhoto(uri:string){
 const cached=await cachedProductPhoto(uri);
 try{
  const response=await fetch(cached.uri);
  if(!response.ok)throw Error('Фото недоступно');
  const bitmap=await createImageBitmap(await response.blob());
  try{
   const scale=Math.min(1,360/Math.max(bitmap.width,bitmap.height));
   const canvas=document.createElement('canvas');
   canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
   const context=canvas.getContext('2d');if(!context)throw Error('Не удалось подготовить фото');
   context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
   context.drawImage(bitmap,0,0,canvas.width,canvas.height);
   return {data:canvas.toDataURL('image/jpeg',.8),width:canvas.width,height:canvas.height};
  }finally{bitmap.close();}
 }finally{cached.release();}
}

export async function shareCatalog(storeName:string,products:Product[],options:CatalogExportOptions,onProgress:(done:number,total:number)=>void){
 if(role()!=='admin')throw Error('Каталог доступен только администратору');
 const items=selectCatalogProducts(products);
 if(!items.length)throw Error('Выберите хотя бы один товар');
 const photos=await prepareCatalogPhotos(items,options.includePhotos,embeddedPhoto,onProgress);
 if(role()!=='admin')throw Error('Каталог доступен только администратору');
 if(options.format==='xlsx'){
  const bytes=await catalogExcel(items,options,photos);
  const url=URL.createObjectURL(new Blob([bytes],{type:catalogExcelMime}));
  const link=document.createElement('a');
  link.href=url;link.download='Каталог товаров.xlsx';
  document.body.append(link);link.click();link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
  return;
 }
 await outputDocument(catalogHTML(storeName,items,options,photos),'Каталог товаров','share');
}
