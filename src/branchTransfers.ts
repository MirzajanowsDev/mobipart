import {oshBranchId,karaBranchId,selectedBranchId} from './branchSelection';
import {supabase} from './supabase';
import type {DocumentLine} from './domain';

export type IncomingTransfer={id:string;number:string;at:string;from:string;lines:Pick<DocumentLine,'productId'|'name'|'qty'|'unit'>[]};
const peers={
 [karaBranchId]:{name:'Ош',url:'https://sgqumdslrfwnenqdgfyh.supabase.co',key:'sb_publishable_tWvgiMNSc_RieNJKGbBUCg_8_zVor9c'},
 [oshBranchId]:{name:'Кара-Суу',url:'https://zgeltaghwswpquyxlpcu.supabase.co',key:'sb_publishable_g7sqYyDDMkbSpc1_pieIqw_udlAtvT8'},
};
export function transferPeer(branch:string|undefined){
 return branch===karaBranchId||branch===oshBranchId?peers[branch]:undefined;
}
export const transferSource=(branch:string)=>branch===oshBranchId?'из Оша':branch===karaBranchId?'из Кара-Суу':'из другого филиала';
const flushing=new Map<string,Promise<void>>();

export async function incomingTransfers():Promise<IncomingTransfer[]>{
 if(!transferPeer(selectedBranchId()))return [];
 const {data,error}=await supabase.rpc('branch_transfer_incoming');
 if(error)throw Error(error.message);
 return data;
}

export function deliverPendingTransfers(){
 const branch=selectedBranchId(),peer=transferPeer(branch);
 if(!branch||!peer)return Promise.resolve();
 const running=flushing.get(branch);
 if(running)return running;
 const delivery=(async()=>{
  const {data,error}=await supabase.rpc('branch_transfer_outgoing');
  if(error)throw Error(error.message);
  for(const item of data as {id:string;body:string;signature:string}[]){
   if(selectedBranchId()!==branch)throw Error('Филиал изменился. Повторите отправку из исходного филиала.');
   const response=await fetch(peer.url+'/rest/v1/rpc/branch_transfer_deliver',{
    method:'POST',headers:{apikey:peer.key,'Content-Type':'application/json'},
    body:JSON.stringify({p_body:item.body,p_signature:item.signature}),
   });
   if(!response.ok)throw Error('Передача сохранена. Повторите отправку в разделе «Передачи».');
   if(selectedBranchId()!==branch)throw Error('Филиал изменился. Проверьте отправку в исходном филиале.');
   const delivered=await supabase.rpc('branch_transfer_delivered',{p_id:item.id});
   if(delivered.error)throw Error(delivered.error.message);
  }
 })().finally(()=>{flushing.delete(branch);});
 flushing.set(branch,delivery);
 return delivery;
}
