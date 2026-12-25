import {oshBranchId,karaBranchId,selectedBranchId} from './branchSelection';
import {CryptoDigestAlgorithm,digestStringAsync} from 'expo-crypto';
import {base64Photo,jpegDataBytes} from './photoBytes';
import {supabase} from './supabase';
import type {BranchDebtRequest,DocumentLine,Movement} from './domain';

export type IncomingTransfer={id:string;number:string;at:string;from:string;onCredit?:boolean;returnNumber?:string;goodsPaid?:number;goodsCredit?:number;lines:Pick<DocumentLine,'productId'|'name'|'qty'|'unit'|'transferUnitPrice'|'transferPriceTier'>[]};
export type TransferProductOptions=Record<string,{targetId?:string;optionIds?:string[]}>;
export async function loadTransferProductOptions(id:string):Promise<TransferProductOptions>{
 const {data,error}=await supabase.rpc('branch_transfer_product_options',{p_id:id});
 if(error)throw Error(error.message);
 return data;
}
export type TransferReturnLine=Required<Pick<DocumentLine,'productId'|'name'|'unit'|'transferUnitPrice'|'transferPriceTier'>>&{maxQty:number;settlementUnitCost:number};
export async function loadTransferReturnLines(branch:string,id:string):Promise<TransferReturnLine[]>{
 if(branch!==oshBranchId||selectedBranchId()!==branch)throw Error('Возврат по передаче доступен в филиале Ош.');
 const {data,error}=await supabase.rpc('branch_transfer_return_options',{p_id:id});
 if(error)throw Error(error.message);
 return data;
}
type BranchDebtLine={id:string;source:string;due:string;total:number;paid:number};
export type BranchReceivable={
 remaining:number;
 requests?:BranchDebtRequest[];
 debts:BranchDebtLine[];
 ledgerDebts?:BranchDebtLine[];
 movements?:Movement[];
};
export async function loadBranchReceivable():Promise<BranchReceivable>{
 const branch=requireTransferBranch();
 const ticket=await supabase.rpc('branch_balance_ticket');
 if(ticket.error)throw Error(ticket.error.message);
 return callTransferPeer(branch,'branch_balance_peer',ticket.data);
}
function requireTransferBranch(){
 const branch=selectedBranchId();
 if(branch!==karaBranchId&&branch!==oshBranchId)throw Error('Межфилиальные расчёты недоступны.');
 return branch;
}
export async function sendBranchDebtOpening(id:string,amount:number,note:string){
 const branch=requireTransferBranch();
 const {data,error}=await supabase.rpc('branch_debt_opening_ticket',{p_id:id,p_amount:amount,p_note:note});
 if(error)throw Error(error.message);
 if(selectedBranchId()!==branch)throw Error('Филиал изменился.');
 const saved=await callTransferPeer<boolean>(branch,'branch_debt_opening_peer',data);
 if(saved!==true)throw Error('Не удалось подтвердить отправку начального долга.');
}
export class BranchDebtDecisionRejected extends Error {}
export async function sendBranchDebtPaymentDecision(id:string,requestId:string,accept:boolean){
 const branch=requireTransferBranch();
 const {data,error}=await supabase.rpc('branch_debt_payment_ticket',{p_id:id,p_request_id:requestId,p_accept:accept});
 if(error)throw Error(error.message);
 if(selectedBranchId()!==branch)throw Error('Филиал изменился.');
 const saved=await callTransferPeer<boolean>(branch,'branch_debt_payment_peer',data);
 if(saved!==true)throw Error('Не удалось подтвердить решение по оплате.');
}
export type TransferDirection='incoming'|'outgoing';
type TransferOutcome={acceptedAt?:string;cancelledAt?:string};
export type TransferHistoryRow=Omit<IncomingTransfer,'from'>&TransferOutcome&{
 delivered?:boolean; peerUnavailable?:boolean; cancellationPending?:boolean;
};
type SignedTransferRequest={body:string;signature:string};
const peers={
 [karaBranchId]:{name:'Mobipart Ош',url:'https://sgqumdslrfwnenqdgfyh.supabase.co',key:'sb_publishable_tWvgiMNSc_RieNJKGbBUCg_8_zVor9c'},
 [oshBranchId]:{name:'Кара-Суу',url:'https://zgeltaghwswpquyxlpcu.supabase.co',key:'sb_publishable_g7sqYyDDMkbSpc1_pieIqw_udlAtvT8'},
};
export function transferPeer(branch:string|undefined){
 return branch===karaBranchId||branch===oshBranchId?peers[branch]:undefined;
}
export const transferBranchName=(branch:string)=>branch===oshBranchId?'Mobipart Ош':branch===karaBranchId?'Кара-Суу':'Другой филиал';
export const transferSource=(branch:string)=>branch===oshBranchId?'из «Mobipart Ош»':branch===karaBranchId?'из Кара-Суу':'из другого филиала';
export const transferTermsLabel=(onCredit?:boolean)=>onCredit?'В долг':'Без долга';
export function transferAmount(lines:IncomingTransfer['lines']){
 if(!lines.length||lines.some(line=>line.transferUnitPrice===undefined))return undefined;
 return lines.reduce((sum,line)=>sum+line.qty*(line.transferUnitPrice??0),0);
}
const flushing=new Map<string,Promise<void>>();

async function callTransferPeer<T>(branch:string,operation:string,request:SignedTransferRequest,jpeg?:string):Promise<T>{
 const peer=transferPeer(branch);
 if(!peer)throw Error('Межфилиальные передачи недоступны.');
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),12_000);
 try{
  const response=await fetch(peer.url+'/rest/v1/rpc/'+operation,{
   method:'POST',headers:{apikey:peer.key,'Content-Type':'application/json'},
   body:JSON.stringify({p_body:request.body,p_signature:request.signature,...(jpeg?{p_jpeg:jpeg}:{})}),signal:controller.signal,
  });
  if(response.ok&&operation==='branch_transfer_deliver')return undefined as T;
  const result=await response.json();
  if(!response.ok){
   if(operation==='branch_debt_payment_peer'){
    if(result?.message==='BRANCH_DEBT_REQUEST_UNAVAILABLE')throw new BranchDebtDecisionRejected('Заявка уже обработана.');
    if(result?.message==='OVERPAYMENT'||result?.message==='DEBT_NOT_FOUND')throw new BranchDebtDecisionRejected('Заявка превышает текущий остаток долга. Отклоните её для сверки суммы.');
   }
   if(result?.message==='TRANSFER_ALREADY_ACCEPTED')throw Error('Передача уже принята. Чтобы вернуть товар, оформите обратную передачу.');
   throw Error('Не удалось получить подтверждение от второго филиала. Попробуйте ещё раз.');
  }
  return result;
 }finally{clearTimeout(timeout);}
}

export async function loadTransferHistory(branch:string,direction:TransferDirection,page:number){
 if(selectedBranchId()!==branch)throw Error('Филиал изменился.');
 const {data,error}=await supabase.rpc('branch_transfer_history',{p_direction:direction,p_offset:page*20});
 if(error)throw Error(error.message);
 const {rows,check}=data as {rows:TransferHistoryRow[];check?:SignedTransferRequest};
 let statuses:Record<string,TransferOutcome>|undefined;
 if(check){
  try{statuses=await callTransferPeer(branch,'branch_transfer_peer_status',check);}catch{/* Local history is available without the peer. */}
 }
 const visible=rows.slice(0,20).map(row=>{
  if(direction==='incoming'||row.cancelledAt)return row;
  const status=statuses?.[row.id];
  return {...row,acceptedAt:status?.acceptedAt,cancellationPending:!!status?.cancelledAt,
   delivered:row.delivered||!!status,peerUnavailable:!statuses};
 });
 return {rows:visible,hasNext:rows.length>20};
}

export async function cancelOutgoingTransfer(branch:string,id:string){
 if(selectedBranchId()!==branch)throw Error('Филиал изменился.');
 const prepared=await supabase.rpc('branch_transfer_cancel_prepare',{p_id:id});
 if(prepared.error)throw Error(prepared.error.message);
 if(prepared.data.cancelled)return;
 if(selectedBranchId()!==branch)throw Error('Филиал изменился.');
 const result=await callTransferPeer<{signature:string}>(branch,'branch_transfer_cancel_remote',prepared.data);
 if(selectedBranchId()!==branch)throw Error('Откройте исходный филиал и завершите отмену.');
 const finished=await supabase.rpc('branch_transfer_cancel_finish',{p_id:id,p_signature:result.signature});
 if(finished.error)throw Error('Не удалось вернуть остаток. Повторите отмену из исходного филиала.');
}

export async function incomingTransfers():Promise<IncomingTransfer[]>{
 if(!transferPeer(selectedBranchId()))return [];
 const {data,error}=await supabase.rpc('branch_transfer_incoming');
 if(error)throw Error(error.message);
 return data;
}

async function transferPhotos<T>(photos:T[],send:(photo:T)=>Promise<void>){
 const batchSize=3;
 for(let start=0;start<photos.length;start+=batchSize){
  const batch=await Promise.allSettled(photos.slice(start,start+batchSize).map(send));
  const failure=batch.find(result=>result.status==='rejected');
  if(failure)throw failure.reason;
 }
}
async function sendTransferPhoto(branch:string,id:string,position:number,uri:string,resend=false){
 if(selectedBranchId()!==branch)throw Error('Филиал изменился. Повторите отправку.');
 const storage=supabase.storage.from('product-photos');
 const source=await storage.createSignedUrl(uri.slice(10),300);
 if(source.error||!source.data?.signedUrl)throw Error('Фото товара недоступно. Проверьте его в исходном филиале.');
 const response=await fetch(source.data.signedUrl);
 if(!response.ok)throw Error('Не удалось загрузить фото товара для передачи.');
 const bytes=new Uint8Array(await response.arrayBuffer());
 const jpeg=base64Photo(bytes);
 const digest=await digestStringAsync(CryptoDigestAlgorithm.SHA256,jpeg);
 if(selectedBranchId()!==branch)throw Error('Филиал изменился. Повторите отправку.');
 const signed=await supabase.rpc(resend?'branch_transfer_photo_resend_sign':'branch_transfer_photo_sign',{p_id:id,p_position:position,p_digest:digest});
 if(signed.error)throw Error(signed.error.message);
 await callTransferPeer(branch,'branch_transfer_photo_deliver',signed.data,jpeg);
}

export async function resendTransferPhotos(branch:string,id:string){
 if(selectedBranchId()!==branch)throw Error('Филиал изменился.');
 const plan=await supabase.rpc('branch_transfer_photo_resend_plan',{p_id:id});
 if(plan.error)throw Error(plan.error.message);
 const photos=plan.data as {position:number;uri:string}[];
 if(!photos.length)throw Error('В исходных карточках нет фото для этой передачи.');
 await transferPhotos(photos,photo=>sendTransferPhoto(branch,id,photo.position,photo.uri,true));
 return photos.length;
}

export async function pendingAcceptedTransferPhotos():Promise<string[]>{
 const result=await supabase.rpc('branch_transfer_pending_photo_imports');
 if(result.error)throw result.error;
 return result.data as string[];
}

export async function listStagedTransferPhotos(id:string):Promise<number[]>{
 const result=await supabase.rpc('branch_transfer_resend_data',{p_id:id});
 if(result.error)throw Error(result.error.message);
 return result.data;
}
export async function stagedTransferPhoto(id:string,position:number):Promise<string>{
 const result=await supabase.rpc('branch_transfer_resend_data',{p_id:id,p_position:position});
 if(result.error)throw Error(result.error.message);
 return 'data:image/jpeg;base64,'+result.data;
}

export async function prepareIncomingTransferPhotos(branch:string,id:string,restoring=false){
 let rpc=restoring?'branch_transfer_resend_data':'branch_transfer_photo_data';
 let plan=await supabase.rpc(rpc,{p_id:id});
 if(plan.error)throw plan.error;
 if(!restoring&&!plan.data?.length){
  rpc='branch_transfer_resend_data';
  plan=await supabase.rpc(rpc,{p_id:id});
  if(plan.error)throw plan.error;
 }
 const positions=plan.data as number[];
 if(restoring&&!positions.length)throw Error('Фотографии ещё не досланы. Откройте эту передачу в филиале-отправителе и нажмите «Дослать фото».');
 await transferPhotos(positions,async position=>{
  if(selectedBranchId()!==branch)throw Error('Филиал изменился. Повторите приёмку.');
  const source=await supabase.rpc(rpc,{p_id:id,p_position:position});
  if(source.error)throw source.error;
  await storeTransferPhoto(branch,id,position,jpegDataBytes('data:image/jpeg;base64,'+source.data));
 });
}

async function storeTransferPhoto(branch:string,id:string,position:number,bytes:Uint8Array){
 if(selectedBranchId()!==branch)throw Error('Филиал изменился. Повторите приёмку.');
 const storage=supabase.storage.from('product-photos');
 const path=branch+'/branch-transfer/'+id+'/'+position+'.jpg';
 const upload=await storage.upload(path,bytes,{contentType:'image/jpeg',upsert:false});
 if(upload.error){
  const existing=await storage.createSignedUrl(path,60);
  if(existing.error||!existing.data?.signedUrl)throw upload.error;
 }
}

export function deliverPendingTransfers(includeNew=false):Promise<void>{
 const branch=selectedBranchId(),peer=transferPeer(branch);
 if(!branch||!peer)return Promise.resolve();
 const running=flushing.get(branch);
 if(running)return includeNew?running.then(()=>{if(selectedBranchId()===branch)return deliverPendingTransfers();}):running;
 const delivery=(async()=>{
  const {data,error}=await supabase.rpc('branch_transfer_outgoing');
  if(error)throw Error(error.message);
  for(const item of data as {id:string;body:string;signature:string}[]){
   if(selectedBranchId()!==branch)throw Error('Филиал изменился. Повторите отправку из исходного филиала.');
   await callTransferPeer(branch,'branch_transfer_deliver',item);
   if(selectedBranchId()!==branch)throw Error('Филиал изменился. Проверьте отправку в исходном филиале.');
   const body=JSON.parse(item.body) as {lines:{photoUri?:string}[]};
   const photos=body.lines.flatMap((line,index)=>line.photoUri?[{uri:line.photoUri,position:index+1}]:[]);
   await transferPhotos(photos,photo=>sendTransferPhoto(branch,item.id,photo.position,photo.uri));
   if(selectedBranchId()!==branch)throw Error('Филиал изменился. Проверьте отправку в исходном филиале.');
   const delivered=await supabase.rpc('branch_transfer_delivered',{p_id:item.id});
   if(delivered.error)throw Error(delivered.error.message);
  }
 })().finally(()=>{flushing.delete(branch);});
 flushing.set(branch,delivery);
 return delivery;
}
