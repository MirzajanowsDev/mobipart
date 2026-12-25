import type {Store} from './domain';
import type {CloudContext} from './repository';

function isRecord(value:unknown):value is Record<string,unknown>{
 return value!==null&&typeof value==='object'&&!Array.isArray(value);
}

function keyAllowed(key:string){
 return key!=='__proto__'&&key!=='constructor'&&key!=='prototype';
}

function applyArray(previous:unknown,patch:unknown){
 if(!Array.isArray(previous)||!isRecord(patch))return undefined;
 const {length,offset,rows}=patch;
 if(typeof length!=='number'||!Number.isSafeInteger(length)||length<0||
    typeof offset!=='number'||!Number.isSafeInteger(offset)||offset<0||offset>length||
    !Array.isArray(rows)||length>previous.length+rows.length)return undefined;

 const retained=previous.slice(0,length-offset);
 const next=offset===0?retained:[...Array<unknown>(offset).fill(undefined),...retained];
 let last=-1;
 for(const entry of rows){
  if(!Array.isArray(entry)||entry.length!==2)return undefined;
  const [index,value]=entry;
  if(!Number.isSafeInteger(index)||index<=last||index>=length||index>next.length)return undefined;
  if(last+1<offset&&index!==last+1)return undefined;
  next[index]=value;
  last=index;
 }
 if(last+1<offset||next.length!==length)return undefined;
 return next;
}

export function isStoreDelta(value:unknown):boolean{
 return isRecord(value)&&value.kind==='delta';
}

export function applyStoreDelta(base:CloudContext,value:unknown):CloudContext|undefined{
 if(!base.payload||!isRecord(value)||value.kind!=='delta'||value.orgId!==base.orgId||
    value.role!==base.role||value.baseUpdatedAt!==base.updatedAt||
    value.baseActivityId!==(base.payload.activity?.[0]?.id||0)||
    typeof value.updatedAt!=='string'||!isRecord(value.patch))return undefined;

 const {set,remove,arrays}=value.patch;
 if(!isRecord(set)||!Array.isArray(remove)||!isRecord(arrays))return undefined;
 const payload:Record<string,unknown>={...base.payload};
 for(const key of remove){
  if(typeof key!=='string'||!keyAllowed(key))return undefined;
  delete payload[key];
 }
 for(const [key,item] of Object.entries(set)){
  if(!keyAllowed(key))return undefined;
  payload[key]=item;
 }
 for(const [key,patch] of Object.entries(arrays)){
  if(!keyAllowed(key)||Object.prototype.hasOwnProperty.call(set,key))return undefined;
  const next=applyArray(payload[key],patch);
  if(!next)return undefined;
  payload[key]=next;
 }
 if(payload.version!==1||!['products','contacts','debts','movements','processed'].every(key=>Array.isArray(payload[key])))return undefined;
 const store=payload as Store;
 return {orgId:base.orgId,role:base.role,updatedAt:value.updatedAt,payload:store,activity:store.activity};
}
