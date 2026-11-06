/** Decode a prepared JPEG directly so desktop uploads do not depend on temporary blob URLs. */
export function jpegDataBytes(uri:string):Uint8Array{
 const prefix='data:image/jpeg;base64,';
 if(!uri.startsWith(prefix))throw Error('Неподдерживаемый формат фотографии. Выберите фото заново.');
 try{const binary=atob(uri.slice(prefix.length));const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);if(!bytes.length)throw Error();return bytes;}
 catch{throw Error('Не удалось прочитать фотографию. Выберите фото заново.');}
}
