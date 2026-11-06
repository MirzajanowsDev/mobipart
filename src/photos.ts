import * as ImagePicker from 'expo-image-picker';
import {ImageManipulator,SaveFormat} from 'expo-image-manipulator';
import {Directory,File,Paths} from 'expo-file-system';
import {randomUUID} from 'expo-crypto';
import {Alert,Linking,Platform} from 'react-native';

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
 if(!size||size>10*1024*1024)throw Error('Выберите фотографию размером до 10 МБ.');
 const context=ImageManipulator.manipulate(asset.uri);
 let rendered:Awaited<ReturnType<typeof context.renderAsync>>|undefined;
 try{
  if(Math.max(asset.width,asset.height)>1200)context.resize(asset.width>=asset.height?{width:1200,height:null}:{width:null,height:1200});
  rendered=await context.renderAsync();
  const image=await rendered.saveAsync({format:SaveFormat.JPEG,compress:0.8,base64:Platform.OS==='web'});
  if(Platform.OS==='web'){
   if(!image.base64)throw Error('Не удалось подготовить фото. Выберите другое изображение.');
   URL.revokeObjectURL(image.uri);
   return 'data:image/jpeg;base64,'+image.base64;
  }
  return image.uri;
 }finally{rendered?.release();context.release();}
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
