import React,{useState} from 'react';
import {Modal,ScrollView,View} from 'react-native';
import {saleReturnLines,saleReturnQuote,type Command,type Movement,type Store} from './domain';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {Button,Card,Field,Label,Row,Title,useTheme} from './ui';

export function SaleReturn({store,sale,all,busy,error,onClose,onConfirm}:{store:Store;sale:Movement;all:boolean;busy:boolean;error:string;onClose:()=>void;onConfirm:(command:Extract<Command,{type:'saleReturn'}>)=>void}){
 const {format}=useCurrencyDisplay();
 const {C,styles}=useTheme(),available=saleReturnLines(store,sale);
 const [quantities,setQuantities]=useState<Record<string,string>>(()=>Object.fromEntries(available.map(l=>[l.productId,all?String(l.qty):'0'])));
 const [method,setMethod]=useState<'cash'|'transfer'>(sale.paymentMethod||'cash');
 const selection=available.filter(l=>quantities[l.productId]!==''&&quantities[l.productId]!=='0').map(l=>({productId:l.productId,qty:Number(quantities[l.productId])}));
 let quote:ReturnType<typeof saleReturnQuote>|undefined,problem='';
 try{if(selection.length)quote=saleReturnQuote(store,sale,selection);}catch(e){problem=e instanceof Error?e.message:String(e);}
 const history=store.movements.filter(m=>m.kind==='return'&&!m.voided&&m.saleId===sale.id);
 return <Modal visible transparent animationType="fade" onRequestClose={()=>{if(!busy)onClose();}}><View style={styles.modalScrim}><View style={{width:'100%',maxWidth:720,maxHeight:'92%',alignSelf:'center',backgroundColor:C.bg,borderRadius:16,overflow:'hidden'}}>
  <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
   <View style={[styles.actions,{justifyContent:'space-between'}]}><Title>Возврат товара</Title><Button disabled={busy} secondary title="Закрыть" onPress={onClose}/></View>
   <Label>{sale.documentNumber||sale.title} · {sale.customerName||'Покупатель не указан'}</Label>
   <Label>Укажите количество возвращённых товаров. Цены и скидка берутся из исходной продажи.</Label>
   {!!available.length&&<View style={styles.actions}><Button disabled={busy} secondary title="Вернуть всё" onPress={()=>setQuantities(Object.fromEntries(available.map(l=>[l.productId,String(l.qty)])))}/><Button disabled={busy} secondary title="Снять выбор" onPress={()=>setQuantities({})}/></View>}
   {!available.length&&<Label>Все товары этой продажи уже возвращены.</Label>}
   {available.map(l=><Card key={l.productId}><Row title={l.name} sub={'Можно вернуть: '+l.qty+' '+(l.unit||'шт.')} value={format(l.price)}/><Field label={'Вернуть: '+l.name} value={quantities[l.productId]||''} onChange={text=>setQuantities(q=>({...q,[l.productId]:text}))} numeric/></Card>)}
   {quote&&<Card><Row title="Стоимость возврата со скидкой" value={format(quote.amount)}/><Row title="Уменьшить долг" value={format(quote.debtReduction)}/><Row title="Вернуть деньги клиенту" value={format(quote.refund)}/><Label>Сначала уменьшается непогашенный долг по этой продаже. Остаток суммы возвращается клиенту.</Label>{quote.refund>0&&<View style={styles.actions}><Button disabled={busy} secondary={method!=='cash'} title="Наличные" onPress={()=>setMethod('cash')}/><Button disabled={busy} secondary={method!=='transfer'} title="Перевод" onPress={()=>setMethod('transfer')}/></View>}</Card>}
   {!!(problem||error)&&<Label>{error||problem}</Label>}
   {!!available.length&&<Button disabled={busy||!quote} title={busy?'Сохраняем…':'Подтвердить возврат'} onPress={()=>{if(quote)onConfirm({type:'saleReturn',saleId:sale.id,expectedMovement:sale,expectedDebt:store.debts.find(d=>d.id===sale.debtId),lines:selection,paymentMethod:method});}}/>}
   {!!history.length&&<><Title>История возвратов</Title>{history.map(m=><Card key={m.id}><Row title={new Date(m.at).toLocaleString('ru-RU',{timeZone:'Asia/Bishkek'})} value={format(-m.revenue)}/>{m.lines?.map(l=><Label key={l.productId}>{l.name} · {l.qty} {l.unit||'шт.'}</Label>)}<Label>Возвращено денег: {format(-m.cash)} · долг уменьшен: {format(m.debtReduction||0)}</Label></Card>)}</>}
  </ScrollView>
 </View></View></Modal>;
}
