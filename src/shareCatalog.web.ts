import type {Product} from './domain';
import {catalogHTML,selectCatalogProducts} from './catalog';
import {cachedProductPhoto} from './photoCache';
import {role} from './repository';
async function embeddedPhoto(uri:string){
 const cached=await cachedProductPhoto(uri);
 try{
 uri=cached.uri;
 const response=await fetch(uri);if(!response.ok)throw Error('Фото недоступно');
 const bitmap=await createImageBitmap(await response.blob()),scale=Math.min(1,360/Math.max(bitmap.width,bitmap.height));
 const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
 const context=canvas.getContext('2d');if(!context)throw Error('Не удалось подготовить фото');
 context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();return canvas.toDataURL('image/jpeg',.8);
 }finally{cached.release();}
}
export async function shareCatalog(storeName:string,products:Product[],showPrices:boolean,onProgress:(done:number,total:number)=>void){
 if(role()!=='admin')throw Error('Каталог доступен только администратору');
 if(!window.storeDesktop)throw Error('Сохранение PDF доступно в Windows-приложении');
 const items=selectCatalogProducts(products);if(!items.length)throw Error('Выберите хотя бы один товар');
 const photos=new Map<string,string>();
 for(let i=0;i<items.length;i++){if(items[i].photoUri)photos.set(items[i].id,await embeddedPhoto(items[i].photoUri!));onProgress(i+1,items.length);}
 if(role()!=='admin')throw Error('Каталог доступен только администратору');
 await window.storeDesktop.document({html:catalogHTML(storeName,items,showPrices,photos),name:'catalog-'+Date.now()+'.pdf',mode:'save'});
}
