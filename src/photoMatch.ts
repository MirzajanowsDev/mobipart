import type {Product} from './domain';

export const photoMatchSize=64;
type Fingerprint={color:Float32Array;light:Float32Array;shape:Float32Array};
export type PhotoSignature=Fingerprint[];
export type PhotoMatch={product:Product;distance:number};
const matchLimit=12;
const threshold=.32;
const scales=[1,.76,.54];

export function encodePhotoSignature(signature:PhotoSignature):Uint8Array{
 const floats=new Float32Array(scales.length*(12+64+112));
 let offset=0;
 for(const {color,light,shape} of signature){
  for(const values of [color,light,shape]){floats.set(values,offset);offset+=values.length;}
 }
 return new Uint8Array(floats.buffer);
}

export function decodePhotoSignature(bytes:Uint8Array):PhotoSignature|undefined{
 const length=12+64+112;
 if(bytes.byteLength!==scales.length*length*4)return;
 const raw=new Float32Array(bytes.slice().buffer);
 return scales.map((_,index)=>{
  const offset=index*length;
  return {color:raw.subarray(offset,offset+12),light:raw.subarray(offset+12,offset+76),shape:raw.subarray(offset+76,offset+length)};
 });
}

function fingerprint(pixels:ArrayLike<number>,zoom:number):Fingerprint{
 const color=new Float32Array(12),light=new Float32Array(64),shape=new Float32Array(112);
 const span=photoMatchSize*zoom,offset=(photoMatchSize-span)/2;
 for(let y=0;y<32;y++)for(let x=0;x<32;x++){
  const px=Math.floor(offset+(x+.5)*span/32),py=Math.floor(offset+(y+.5)*span/32);
  const index=(py*photoMatchSize+px)*4;
  const r=pixels[index]/255,g=pixels[index+1]/255,b=pixels[index+2]/255;
  const high=Math.max(r,g,b),low=Math.min(r,g,b),chroma=high-low;
  const hue=chroma===0?0:high===r?(g-b)/chroma:high===g?2+(b-r)/chroma:4+(r-g)/chroma;
  const weight=Math.min(1,chroma*3);
  color[Math.floor(((hue+6)%6)*1.5)]+=weight/1024;
  color[9+Math.min(2,Math.floor(high*3))]+=(1-weight)/1024;
  light[(y>>2)*8+(x>>2)]+=(.299*r+.587*g+.114*b)/16;
 }
 let average=0,variance=0,index=0;
 for(const value of light)average+=value/64;
 for(const value of light)variance+=(value-average)**2/64;
 const contrast=Math.max(.12,Math.sqrt(variance));
 for(let y=0;y<8;y++)for(let x=0;x<8;x++){
  const i=y*8+x;
  if(x<7)shape[index++]=Math.max(-1,Math.min(1,(light[i+1]-light[i])/contrast));
  if(y<7)shape[index++]=Math.max(-1,Math.min(1,(light[i+8]-light[i])/contrast));
 }
 for(let i=0;i<light.length;i++)light[i]=Math.max(-1,Math.min(1,(light[i]-average)/contrast));
 return {color,light,shape};
}

export function photoSignature(pixels:ArrayLike<number>):PhotoSignature{
 return scales.map(zoom=>fingerprint(pixels,zoom));
}

function difference(a:Float32Array,b:Float32Array){
 let result=0;
 for(let i=0;i<a.length;i++)result+=Math.abs(a[i]-b[i]);
 return result;
}

export function photoDistance(query:PhotoSignature,candidate:PhotoSignature){
 let best=Infinity;
 for(const [i,a] of query.entries())for(const [j,b] of candidate.entries()){
  const color=.36*difference(a.color,b.color)/2+.028*(i+j);
  if(color>=best)continue;
  const light=color+.34*difference(a.light,b.light)/128;
  if(light>=best)continue;
  best=Math.min(best,light+.30*difference(a.shape,b.shape)/224);
 }
 return best;
}

export async function matchProductPhotos(
 products:Product[],query:PhotoSignature,describe:(uri:string)=>Promise<PhotoSignature>,
 signal:AbortSignal,onProgress:(done:number,total:number,matches:PhotoMatch[])=>void,
 cache:ReadonlyMap<string,PhotoSignature>=new Map(),
){
 const candidates=products.filter(product=>!!product.photoUri);
 const missing:Product[]=[];
 const matches:PhotoMatch[]=[];
 const order=(a:PhotoMatch,b:PhotoMatch)=>a.distance-b.distance||a.product.name.localeCompare(b.product.name,'ru');
 let next=0,done=0,unavailable=0,reportedMatch=false;
 function rank(product:Product,signature:PhotoSignature){
  const distance=photoDistance(query,signature);
  if(distance>threshold)return;
  const item={product,distance};
  if(matches.length===matchLimit&&order(item,matches[matchLimit-1])>=0)return;
  matches.push(item);matches.sort(order);
  if(matches.length>matchLimit)matches.pop();
 }
 function progress(){
  if(signal.aborted)return;
  reportedMatch=matches.length>0;
  onProgress(done,candidates.length,[...matches]);
 }
 for(const product of candidates){
  if(signal.aborted)break;
  const signature=cache.get(product.photoUri!);
  if(!signature){missing.push(product);continue;}
  rank(product,signature);done++;
  if(done%256===0){
   progress();
   await new Promise(resolve=>setTimeout(resolve,0));
  }
 }
 if(done)progress();
 async function compare(){
  while(!signal.aborted&&next<missing.length){
   const product=missing[next++];
   try{
    const signature=await describe(product.photoUri!);
    if(signal.aborted)return;
    rank(product,signature);
   }catch{unavailable++;}
   if(signal.aborted)return;
   done++;
   if((!reportedMatch&&matches.length>0)||done%8===0||done===candidates.length)progress();
  }
 }
 await Promise.all(Array.from({length:Math.min(6,missing.length)},compare));
 return {matches,unavailable};
}
