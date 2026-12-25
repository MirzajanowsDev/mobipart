import {getDocumentAsync} from 'expo-document-picker';
import {File} from 'expo-file-system';
import {parseProductFile} from './productImport';
import {prepareImportedProductPhoto} from './photos';

export async function pickProductImportFile(mode:'catalog'|'receipt'='catalog'){
 const picked=await getDocumentAsync({type:'*/*',copyToCacheDirectory:true,base64:false});
 if(picked.canceled)return;
 const asset=picked.assets[0],source=asset.file||new File(asset.uri);
 let bytes:ArrayBuffer;
 try{
  const maxMB=mode==='catalog'&&/\.xlsx$/i.test(asset.name)?20:4;
  if((asset.size??source.size)>maxMB*1024*1024)throw Error('Файл больше '+maxMB+' МБ. Разделите список на части.');
  bytes=await source.arrayBuffer();
 }finally{
  if(asset.file&&asset.uri.startsWith('blob:'))URL.revokeObjectURL(asset.uri);
 }
 const rows=await parseProductFile(asset.name,bytes,mode);
 if(rows.length>2000)throw Error('В одном файле может быть до 2 000 товаров.');
 for(let index=0;index<rows.length;index+=4){
  await Promise.all(rows.slice(index,index+4).map(async row=>{
   if(!row.photo)return;
   try{row.photoUri=await prepareImportedProductPhoto(row.photo);}
   catch{row.photoWarning=true;}
   finally{delete row.photo;}
  }));
 }
 return {name:asset.name,rows};
}
