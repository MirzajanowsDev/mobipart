import React,{useEffect,useState} from 'react';
import {Modal,ScrollView,View} from 'react-native';
import {loadTransferHistory,loadTransferReturnLines,resendTransferPhotos,transferAmount,transferBranchName,transferTermsLabel,type TransferDirection,type TransferHistoryRow,type TransferReturnLine} from './branchTransfers';
import {oshBranchId} from './branchSelection';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {transferPriceLabel,type Command} from './domain';
import {Button,Card,Field,Label,Row,Title,useTheme} from './ui';

const dateTime=new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Bishkek',dateStyle:'short',timeStyle:'short'});
const timestamp=(value:string)=>dateTime.format(new Date(value));

const directionLabel=(local:string,peer:string)=>({outgoing:local+' → '+peer,incoming:peer+' → '+local});

function transferStatus(row:TransferHistoryRow,direction:TransferDirection){
 if(row.cancelledAt)return 'Отменена · '+timestamp(row.cancelledAt);
 if(row.acceptedAt)return 'Принята · '+timestamp(row.acceptedAt);
 if(row.cancellationPending)return 'Нужно завершить отмену';
 if(row.peerUnavailable)return 'Статус второго филиала недоступен';
 return direction==='incoming'||row.delivered?'Ожидает приёмки':'Ожидает отправки';
}

type ReturnCommand=Extract<Command,{type:'branchTransferSend'}>;

function TransferReturn({branch,source,blocked,debtBalance,onBack,onSave}:{branch:string;source:TransferHistoryRow;blocked:boolean;debtBalance:number;onBack:()=>void;onSave:(command:ReturnCommand)=>Promise<boolean>}){
 const {styles}=useTheme();
 const {format}=useCurrencyDisplay();
 const [lines,setLines]=useState<TransferReturnLine[]>();
 const [quantities,setQuantities]=useState<Record<string,string>>({});
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{
  let active=true;
  void loadTransferReturnLines(branch,source.id).then(options=>{
   if(!active)return;
   setLines(options);
   setQuantities(Object.fromEntries(options.map(line=>[line.productId,String(line.maxQty)])));
  }).catch(()=>{if(active)setError('Не удалось загрузить остатки по передаче. Откройте её заново.');});
  return ()=>{active=false;};
 },[branch,source.id]);
 const rows=(lines??[]).map(line=>({...line,qty:Number(quantities[line.productId]||0)}));
 const valid=rows.every(line=>Number.isSafeInteger(line.qty)&&line.qty>=0&&line.qty<=line.maxQty);
 const total=rows.reduce((sum,line)=>sum+line.qty*line.transferUnitPrice,0);
 const settlementTotal=rows.reduce((sum,line)=>sum+line.qty*line.settlementUnitCost,0);
 async function submit(){
  setSaving(true);setError('');
  try{
   const ok=await onSave({type:'branchTransferSend',returnOf:source.id,
    lines:rows.filter(line=>line.qty>0).map(({productId,qty})=>({productId,qty}))});
   if(!ok)setError('Возврат не подтверждён. Проверьте сообщение об операции.');
  }finally{setSaving(false);}
 }
 return <ScrollView style={{flexShrink:1}} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
  <Card>
   <Title>Возврат по передаче {source.number}</Title>
   <Label>Долг погашается по исходной закупочной цене Кара-Суу. Чтобы исключить позицию, укажите 0.</Label>
   {!lines&&!error&&<Label>Проверяем остатки…</Label>}
   {lines?.length===0&&<Label>Нет доступных позиций с сохранённой ценой.</Label>}
   {rows.map(line=><View key={line.productId} style={{gap:6}}>
    <Row title={line.name} sub={'Для зачёта · '+format(line.settlementUnitCost)+' за ед.'}/>
    <Field label={'Количество · '+line.name+' (до '+line.maxQty+' '+line.unit+')'} numeric value={quantities[line.productId]??''}
     onChange={value=>setQuantities(current=>({...current,[line.productId]:value.replace(/[^0-9]/g,'')}))}/>
   </View>)}
   {!!rows.length&&<>
    <Row title="В погашение долга" value={format(Math.min(settlementTotal,debtBalance))}/>
    {settlementTotal>debtBalance&&<Row title="Долг Кара-Суу перед Ошем" value={format(settlementTotal-debtBalance)}/>}
    <Row title="Сумма по документу возврата" value={format(total)}/>
   </>}
   {!!error&&<Label>{error}</Label>}
   <View style={styles.actions}>
    <Button title="Назад" secondary disabled={saving} onPress={onBack}/>
    <Button title={saving?'Отправляем…':'Вернуть в Кара-Суу'} disabled={saving||blocked||!valid||!rows.some(line=>line.qty>0)
     ||!Number.isFinite(settlementTotal)||settlementTotal>100_000_000_000||total>100_000_000_000} onPress={()=>void submit()}/>
   </View>
  </Card>
 </ScrollView>;
}

export function TransferHistory({branch,peerName,blocked,debtBalance,onClose,onCancel,onReturn,onEditReceipt}:{
 branch:string;peerName:string;blocked:boolean;debtBalance:number;onClose:()=>void;onCancel:(id:string)=>Promise<string|undefined>;onReturn:(command:ReturnCommand)=>Promise<boolean>;onEditReceipt:(row:TransferHistoryRow)=>void;
}){
 const {C,styles}=useTheme();
 const {format}=useCurrencyDisplay();
 const localName=transferBranchName(branch);
 const route=directionLabel(localName,peerName);
 const [direction,setDirection]=useState<TransferDirection>('outgoing');
 const [page,setPage]=useState(0),[revision,setRevision]=useState(0);
 const [result,setResult]=useState<{rows:TransferHistoryRow[];hasNext:boolean}>();
 const [expanded,setExpanded]=useState('');
 const [confirm,setConfirm]=useState<TransferHistoryRow>();
 const [returnSource,setReturnSource]=useState<TransferHistoryRow>();
 const [loadError,setLoadError]=useState(''),[cancelError,setCancelError]=useState('');
 const [cancelling,setCancelling]=useState(false);
 const [resending,setResending]=useState(''),[photosStatus,setPhotosStatus]=useState('');
 useEffect(()=>{
  let active=true;
  void loadTransferHistory(branch,direction,page).then(value=>{
   if(active)setResult(value);
  }).catch(error=>{if(active)setLoadError(error instanceof Error?error.message:String(error));});
  return ()=>{active=false;};
 },[branch,direction,page,revision]);

 function refresh(){
  setResult(undefined);setLoadError('');setRevision(value=>value+1);
 }

 function changeDirection(next:TransferDirection){
  if(next===direction)return;
  setDirection(next);setPage(0);setExpanded('');setConfirm(undefined);setCancelError('');refresh();
 }

 async function cancel(){
  if(!confirm||cancelling||blocked)return;
  setCancelling(true);setCancelError('');
  try{
   const error=await onCancel(confirm.id);
   if(error)setCancelError(error);
   setConfirm(undefined);refresh();
  }finally{setCancelling(false);}
 }

 async function resend(row:TransferHistoryRow){
  if(resending||blocked)return;
  setResending(row.id);setPhotosStatus('');
  try{
   const count=await resendTransferPhotos(branch,row.id);
   setPhotosStatus('Фото отправлены: '+count+'. В филиале-получателе откройте передачу и нажмите «Восстановить фото».');
  }catch(error){setPhotosStatus(error instanceof Error?error.message:String(error));}
  finally{setResending('');}
 }

 function close(){
  if(cancelling||resending)return;
  if(confirm)setConfirm(undefined);else if(returnSource)setReturnSource(undefined);else onClose();
 }

 return <Modal visible transparent animationType="fade" onRequestClose={close}>
  <View style={styles.modalScrim}>
   <View style={{width:'100%',maxWidth:760,alignSelf:'center',maxHeight:'92%',backgroundColor:C.bg,borderRadius:16,overflow:'hidden'}}>
    <View style={[styles.actions,{padding:12,alignItems:'center',justifyContent:'space-between'}]}>
     <Title>{confirm?'Отменить передачу?':'История передач'}</Title>
     <Button secondary title="Закрыть" disabled={cancelling} onPress={close}/>
    </View>
    {returnSource?<TransferReturn branch={branch} source={returnSource} blocked={blocked} debtBalance={debtBalance} onBack={()=>setReturnSource(undefined)}
     onSave={async command=>{const ok=await onReturn(command);if(ok)onClose();return ok;}}/>:confirm?<ScrollView style={{flexShrink:1}} contentContainerStyle={styles.content}>
     <Card>
      <Row title={confirm.number||'Передача'} sub={route.outgoing}/>
      <Label>Если второй филиал ещё не принял передачу, товары вернутся на ваш склад.</Label>
      <View style={styles.actions}>
       <Button secondary title="Назад" disabled={cancelling} onPress={()=>setConfirm(undefined)}/>
       <Button title={cancelling?'Отменяем…':'Подтвердить отмену'} disabled={blocked||cancelling} onPress={()=>void cancel()}/>
      </View>
     </Card>
    </ScrollView>:<ScrollView style={{flexShrink:1}} contentContainerStyle={styles.content}>
     <View style={styles.actions}>
      <Button title="Исходящие" secondary={direction!=='outgoing'} onPress={()=>changeDirection('outgoing')}/>
      <Button title="Входящие" secondary={direction!=='incoming'} onPress={()=>changeDirection('incoming')}/>
      <Button title="Обновить историю" secondary onPress={refresh}/>
     </View>
     {!!cancelError&&<Label>{cancelError}</Label>}
     {!!photosStatus&&<Label>{photosStatus}</Label>}
     {loadError?<Label>Не удалось загрузить историю. {loadError}</Label>:!result?<Label>Загружаем историю…</Label>:<>
      {!result.rows.length&&<Label>Передач пока нет.</Label>}
      {result.rows.map(row=>{
       const total=transferAmount(row.lines);
       return <Card key={row.id}>
       <Row title={row.number||'Передача'} sub={timestamp(row.at)+' · '+route[direction]+' · '+row.lines.length+' поз. · '+(row.goodsPaid!=null?'Расчёт товаром':transferTermsLabel(row.onCredit))}
        value={transferStatus(row,direction)} onPress={()=>setExpanded(expanded===row.id?'':row.id)}/>
       {expanded===row.id&&<>
        {!!row.returnNumber&&<Label>Возврат по передаче {row.returnNumber}</Label>}
        {row.goodsPaid!=null&&<Row title="В погашение долга Оша" value={format(row.goodsPaid)}/>}
        {!!row.goodsCredit&&<Row title="Долг Кара-Суу перед Ошем" value={format(row.goodsCredit)}/>}
        {total!==undefined&&<Row title="Итого по передаче" value={format(total)}/>}
        {row.lines.map((line,index)=><View key={line.productId+'-'+index} style={styles.documentLine}><Row title={line.name}
         value={line.qty+' '+(line.unit||'шт.')+(line.transferUnitPrice===undefined?'':' · '+format(line.qty*line.transferUnitPrice))} sub={line.transferUnitPrice===undefined?undefined:transferPriceLabel(line.transferPriceTier)+' · '+format(line.transferUnitPrice)+' за ед.'}/></View>)}
        {direction==='outgoing'&&!row.cancelledAt&&(row.delivered||!!row.acceptedAt)&&
         <Button secondary title={resending===row.id?'Отправляем фото…':'Дослать фото'} disabled={blocked||!!resending} onPress={()=>void resend(row)}/>}
        {direction==='incoming'&&!!row.acceptedAt&&<Button secondary title={branch===oshBranchId?'Цены и фото приёмки':'Восстановить фото'} onPress={()=>onEditReceipt(row)}/>}
        {branch===oshBranchId&&direction==='incoming'&&!!row.acceptedAt&&total!==undefined&&
         <Button secondary title="Вернуть по передаче" disabled={blocked} onPress={()=>setReturnSource(row)}/>}
        {direction==='outgoing'&&!row.cancelledAt&&(row.acceptedAt?
         <Label>Чтобы вернуть товар, оформите обратную передачу.</Label>:
         <Button secondary title={row.cancellationPending?'Завершить отмену':'Отменить передачу'} disabled={blocked}
          onPress={()=>{setConfirm(row);setCancelError('');}}/>)}
       </>}
      </Card>;
      })}
      {(page>0||result.hasNext)&&<View style={styles.actions}>
       <Button secondary title="Предыдущая страница" disabled={page===0} onPress={()=>{setPage(page-1);refresh();}}/>
       <Button secondary title="Следующая страница" disabled={!result.hasNext} onPress={()=>{setPage(page+1);refresh();}}/>
      </View>}
     </>}
    </ScrollView>}
   </View>
  </View>
 </Modal>;
}
