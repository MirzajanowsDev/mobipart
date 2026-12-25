import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {File,Paths} from 'expo-file-system';
import {ImageManipulator,SaveFormat} from 'expo-image-manipulator';
import {randomUUID} from 'expo-crypto';
import type {Product} from './domain';
import {catalogHTML,prepareCatalogPhotos,selectCatalogProducts,type CatalogExportOptions,type CatalogPhoto} from './catalog';
import {catalogExcel,catalogExcelMime} from './catalogExcel';
import {cachedProductPhoto} from './photoCache';
import {role} from './repository';

async function embeddedPhoto(uri:string):Promise<CatalogPhoto>{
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
  return {data:'data:image/jpeg;base64,'+image.base64,width:image.width,height:image.height};
 }finally{
  rendered?.release();context?.release();
  if(downloaded?.exists)downloaded.delete();
  if(compressed?.exists)compressed.delete();
  release?.();
 }
}

export async function shareCatalog(storeName:string,products:Product[],options:CatalogExportOptions,onProgress:(done:number,total:number)=>void){
 if(role()!=='admin')throw Error('Отправка каталога доступна только администратору');
 const items=selectCatalogProducts(products);
 if(!items.length)throw Error('Выберите хотя бы один товар');
 if(!await Sharing.isAvailableAsync())throw Error('Системное меню отправки файлов недоступно');
 const photos=await prepareCatalogPhotos(items,options.includePhotos,embeddedPhoto,onProgress);
 if(role()!=='admin')throw Error('Отправка каталога доступна только администратору');
 const file=new File(Paths.cache,'catalog-'+randomUUID()+'.'+options.format);
 if(options.format==='xlsx'){
  file.write(await catalogExcel(items,options,photos));
  await Sharing.shareAsync(file.uri,{mimeType:catalogExcelMime,UTI:'org.openxmlformats.spreadsheetml.sheet',dialogTitle:'Каталог товаров'});
  return;
 }
 const {uri}=await Print.printToFileAsync({html:catalogHTML(storeName,items,options,photos),width:595.28,height:841.89});
 new File(uri).move(file);
 await Sharing.shareAsync(file.uri,{mimeType:'application/pdf',UTI:'com.adobe.pdf',dialogTitle:'Каталог товаров'});
}