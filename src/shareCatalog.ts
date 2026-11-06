import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {File,Paths} from 'expo-file-system';
import {ImageManipulator,SaveFormat} from 'expo-image-manipulator';
import {randomUUID} from 'expo-crypto';
import type {Product} from './domain';
import {catalogHTML,selectCatalogProducts} from './catalog';
import {cachedProductPhoto} from './photoCache';
import {role} from './repository';

async function embeddedPhoto(uri:string):Promise<string>{
 let source=uri;
 let downloaded:File|undefined;
 let context:ReturnType<typeof ImageManipulator.manipulate>|undefined;
 let rendered:Awaited<ReturnType<NonNullable<typeof context>['renderAsync']>>|undefined;
 let compressed:File|undefined;
 let release:(()=>void)|undefined;
 try{
  if(uri.startsWith('storage://')){
   const cached=await cachedProductPhoto(uri);source=cached.uri;release=cached.release;
  }
  if(/^https?:\/\//.test(source)){
   downloaded=new File(Paths.cache,'catalog-photo-'+randomUUID()+'.jpg');
   await File.downloadFileAsync(source,downloaded);
   source=downloaded.uri;
  }
  context=ImageManipulator.manipulate(source);
  rendered=await context.renderAsync();
  if(Math.max(rendered.width,rendered.height)>360){
   context.resize(rendered.width>=rendered.height?{width:360}:{height:360});
   rendered.release();rendered=undefined;
   rendered=await context.renderAsync();
  }
  const image=await rendered.saveAsync({format:SaveFormat.JPEG,compress:.8,base64:true});
  compressed=new File(image.uri);
  if(!image.base64)throw Error('Не удалось подготовить фото');
  return 'data:image/jpeg;base64,'+image.base64;
 }finally{
  rendered?.release();context?.release();
  if(downloaded?.exists)downloaded.delete();
  if(compressed?.exists)compressed.delete();
  release?.();
 }
}

export async function shareCatalog(storeName:string,products:Product[],showPrices:boolean,onProgress:(done:number,total:number)=>void){
 if(role()!=='admin')throw Error('Отправка каталога доступна только администратору');
 const items=selectCatalogProducts(products);
 if(!items.length)throw Error('Выберите хотя бы один товар');
 if(!await Sharing.isAvailableAsync())throw Error('Системное меню отправки PDF недоступно');
 const photos=new Map<string,string>();
 for(let i=0;i<items.length;i++){
  const p=items[i];
  if(p.photoUri){
   try{photos.set(p.id,await embeddedPhoto(p.photoUri));}
   catch{throw Error(`Не удалось подготовить фото товара «${p.name}». Проверьте подключение и фотографию товара.`);}
  }
  onProgress(i+1,items.length);
 }
 if(role()!=='admin')throw Error('Отправка каталога доступна только администратору');
 const {uri}=await Print.printToFileAsync({html:catalogHTML(storeName,items,showPrices,photos),width:595.28,height:841.89});
 const file=new File(Paths.cache,'catalog-'+(showPrices?'prices-':'no-prices-')+randomUUID()+'.pdf');
 new File(uri).move(file);
 await Sharing.shareAsync(file.uri,{mimeType:'application/pdf',UTI:'.pdf',dialogTitle:'Каталог товаров'});
}
