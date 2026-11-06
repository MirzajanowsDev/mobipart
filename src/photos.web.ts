import * as ImagePicker from 'expo-image-picker';
export async function pickPhoto(camera:boolean):Promise<string|undefined>{
 const options:ImagePicker.ImagePickerOptions={mediaTypes:['images'],allowsMultipleSelection:false,quality:1};
 const result=await(camera?ImagePicker.launchCameraAsync(options):ImagePicker.launchImageLibraryAsync(options));
 if(result.canceled||!result.assets[0])return;
 const asset=result.assets[0],blob=await(await fetch(asset.uri)).blob();
 if(blob.size>10*1024*1024)throw Error('Выберите фотографию размером до 10 МБ.');
 const bitmap=await createImageBitmap(blob),scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));
 const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
 const context=canvas.getContext('2d');if(!context)throw Error('Не удалось подготовить фото');
 context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 return canvas.toDataURL('image/jpeg',.8);
}
export const persistPhoto=(uri:string)=>uri;
export function removePhoto(_uri?:string){}
