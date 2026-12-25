import * as ImagePicker from 'expo-image-picker';
import {ImageManipulator,SaveFormat} from 'expo-image-manipulator';
import {Directory,File,Paths} from 'expo-file-system';
import {randomUUID} from 'expo-crypto';
import {Alert,Image,Linking} from 'react-native';
import type {ImportPhoto} from './productImport';
import {photoMaxSide,photoInputLimit,photoTargetBytes,photoPreferredQuality,photoCompactQuality} from './photoCompression';

const photos=new Directory(Paths.document,'product-photos');
const photoPrefix=photos.uri.replace(/\/$/,'')+'/';
export async function pickPhoto(camera:boolean):Promise<string|undefined>{
 if(camera){
  const permission=await ImagePicker.requestCameraPermissionsAsync();
  if(!permission.granted){
   Alert.alert('Нужен доступ к камере','Разрешите камеру в настройках или выберите фото из галереи.',[
    {text:'Закрыть',style:'cancel'},
    {text:'Настройки',onPress:()=>{void Linking.openSettings().catch(()=>Alert.alert('Настройки недоступны','Откройте настройки приложения вручную.'));}},
   ]);return;
  }
 }
 const options:ImagePicker.ImagePickerOptions={mediaTypes:['images'],allowsMultipleSelection:false,allowsEditing:false,quality:1,exif:false};
 // System photo picker grants access only to the selected image.
 const result=await(camera?ImagePicker.launchCameraAsync(options):ImagePicker.launchImageLibraryAsync(options));
 if(result.canceled||!result.assets[0])return;
 const asset=result.assets[0],size=asset.fileSize??new File(asset.uri).size;
 if(!size||size>photoInputLimit)throw Error('Выберите фотографию размером до 10 МБ.');
 return preparePhoto(asset.uri,size,asset.width,asset.height,asset.mimeType);
}
export async function prepareImportedProductPhoto(photo:ImportPhoto):Promise<string>{
 if(!photo.bytes.length||photo.bytes.length>photoInputLimit)throw Error('Фото больше 10 МБ.');
 const source=new File(Paths.cache,'catalog-import-'+randomUUID()+'.'+photo.extension);
 let result:string|undefined;
 try{
  source.create();
  source.write(photo.bytes);
  const {width,height}=await Image.getSize(source.uri);
  result=await preparePhoto(source.uri,photo.bytes.length,width,height,'image/'+photo.extension);
  return result;
 }finally{
  if(result!==source.uri)discardPreparedPhoto(source.uri);
 }
}

async function preparePhoto(uri:string,size:number,width:number,height:number,mimeType?:string):Promise<string>{
 const longSide=Math.max(width,height);
 const keepOriginal=mimeType==='image/jpeg'&&longSide>0&&longSide<=photoMaxSide;
 if(keepOriginal&&size<=photoTargetBytes)return uri;
 const context=ImageManipulator.manipulate(uri);
 let rendered:Awaited<ReturnType<typeof context.renderAsync>>|undefined;
 try{
  if(longSide>photoMaxSide)context.resize(width>=height?{width:photoMaxSide,height:null}:{width:null,height:photoMaxSide});
  rendered=await context.renderAsync();
  let image=await rendered.saveAsync({format:SaveFormat.JPEG,compress:photoPreferredQuality});
  if(new File(image.uri).size>photoTargetBytes){
   // Both candidates come from the same rendered original to avoid cumulative loss.
   const compact=await rendered.saveAsync({format:SaveFormat.JPEG,compress:photoCompactQuality}).catch(()=>undefined);
   if(compact){
    if(new File(compact.uri).size<new File(image.uri).size){
     discardPreparedPhoto(image.uri);
     image=compact;
    }else discardPreparedPhoto(compact.uri);
   }
  }
  if(keepOriginal&&size<=new File(image.uri).size){
   discardPreparedPhoto(image.uri);
   return uri;
  }
  return image.uri;
 }finally{rendered?.release();context.release();}
}

function discardPreparedPhoto(uri:string){
 try{new File(uri).delete();}catch{/* The temporary file stays in the image cache. */}
}

/** Copy only when committing a product; draft/cancelled images remain in cache. */
export function persistPhoto(uri:string):string{
 if(uri.startsWith(photoPrefix))return uri;
 photos.create({idempotent:true,intermediates:true});
 const file=new File(photos,randomUUID()+'.jpg');
 try{new File(uri).copy(file);return file.uri;}catch(error){removePhoto(file.uri);throw error;}
}
/** Never delete the user's original or any file outside our photo directory. */
export function removePhoto(uri?:string){
 if(!uri||!uri.startsWith(photoPrefix))return;
 try{const file=new File(uri);if(file.exists)file.delete();}catch{/* A leftover file must not invalidate a committed operation. */}
}
