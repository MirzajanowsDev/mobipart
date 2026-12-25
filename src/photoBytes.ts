const digits='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64Photo(bytes:Uint8Array):string{
 const parts:string[]=[];
 // The chunk size is a multiple of three, so padding occurs only at the end.
 for(let start=0;start<bytes.length;start+=12288){
  const end=Math.min(start+12288,bytes.length);
  let text='';
  for(let i=start;i<end;i+=3){
   const a=bytes[i],b=bytes[i+1]??0,c=bytes[i+2]??0;
   text+=digits[a>>2]+digits[((a&3)<<4)|(b>>4)]+(i+1<end?digits[((b&15)<<2)|(c>>6)]:'=')+(i+2<end?digits[c&63]:'=');
  }
  parts.push(text);
 }
 return parts.join('');
}

/** Decode a prepared JPEG without depending on a DOM or temporary blob URLs. */
export function jpegDataBytes(uri:string):Uint8Array{
 const prefix='data:image/jpeg;base64,';
 if(!uri.startsWith(prefix))throw Error('Неподдерживаемый формат фотографии. Выберите фото заново.');
 const encoded=uri.slice(prefix.length);
 if(!encoded.length||encoded.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)){
  throw Error('Не удалось прочитать фотографию. Выберите фото заново.');
 }
 const padding=encoded.endsWith('==')?2:encoded.endsWith('=')?1:0;
 const bytes=new Uint8Array(encoded.length/4*3-padding);
 for(let i=0,j=0;i<encoded.length;i+=4,j+=3){
  const a=digits.indexOf(encoded[i]),b=digits.indexOf(encoded[i+1]);
  const c=Math.max(0,digits.indexOf(encoded[i+2])),d=Math.max(0,digits.indexOf(encoded[i+3]));
  bytes[j]=(a<<2)|(b>>4);
  if(j+1<bytes.length)bytes[j+1]=(b<<4)|(c>>2);
  if(j+2<bytes.length)bytes[j+2]=(c<<6)|d;
 }
 return bytes;
}
