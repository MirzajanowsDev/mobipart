import React,{useMemo,useState} from 'react';
import {KeyboardAvoidingView,Modal,Platform,ScrollView,View} from 'react-native';
import {day,saleReturnLines,saleReturnQuote,type Command,type DocumentLine,type Movement,type Store} from './domain';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {Button,Card,Field,Label,Row,Title,useTheme} from './ui';

type ReturnCommand=Extract<Command,{type:'saleReturn'}>;
type Props={
 store:Store;
 items:{product:{id:string;name:string};qty:number}[];
 busy:boolean;
 blocked:boolean;
 error:string;
 onClose:()=>void;
 onConfirm:(command:ReturnCommand)=>void;
};

export function ReturnCheckout({store,items,busy,blocked,error,onClose,onConfirm}:Props){
 const {format}=useCurrencyDisplay();
 const {C,styles}=useTheme();
 const [customer,setCustomer]=useState(''),[contactId,setContactId]=useState('');
 const [saleId,setSaleId]=useState(''),[method,setMethod]=useState<ReturnCommand['paymentMethod']>();
 const selectedContact=store.contacts.find(c=>c.id===contactId&&!c.archived);
 const query=customer.trim().toLowerCase();
 const digits=query.replace(/\D/g,'');
 const contacts=query?store.contacts.filter(c=>!c.archived&&(c.name.toLowerCase().includes(query)||(digits&&/^[+\d\s().-]+$/.test(query)&&c.phone.replace(/\D/g,'').includes(digits)))).slice(0,12):[];
 const selection=useMemo(()=>items.map(({product,qty})=>({productId:product.id,qty})),[items]);
 const {linked,unlinked}=useMemo(()=>{
  const linked:Movement[]=[],unlinked:Movement[]=[];
  if(!selection.length)return {linked,unlinked};
  const returns=new Map<string,Movement[]>();
  for(const movement of store.movements){
   if(movement.kind!=='return'||movement.voided||!movement.saleId)continue;
   const previous=returns.get(movement.saleId);
   if(previous)previous.push(movement);else returns.set(movement.saleId,[movement]);
  }
  const debtContacts=new Map(store.debts.map(debt=>[debt.id,debt.contactId]));
  for(const sale of store.movements){
   if(sale.kind!=='sale'||sale.voided||!sale.lines?.length)continue;
   const owner=sale.contactId||(sale.debtId&&debtContacts.get(sale.debtId));
   if(selectedContact&&owner&&owner!==selectedContact.id)continue;
   const available=saleReturnLines({movements:returns.get(sale.id)||[]},sale);
   if(selection.every(line=>available.some(l=>l.productId===line.productId&&l.qty>=line.qty))){
    (selectedContact&&owner?linked:unlinked).push(sale);
   }
  }
  return {linked:linked.reverse(),unlinked:unlinked.reverse()};
 },[store,selectedContact,selection]);
 const candidates=[...linked,...unlinked];
 const sale=candidates.find(m=>m.id===saleId)||(linked.length===1?linked[0]:undefined);
 const paymentMethod=method||sale?.paymentMethod||'cash';
 let quote:ReturnType<typeof saleReturnQuote>|undefined,problem='';
 if(sale){try{quote=saleReturnQuote(store,sale,selection);}catch(e){problem=e instanceof Error?e.message:String(e);}}
 const resetSale=()=>{setSaleId('');setMethod(undefined);};
 return <Modal visible transparent animationType="fade" onRequestClose={()=>{if(!busy)onClose();}}>
  <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={styles.modalScrim}>
   <View style={{width:'100%',maxWidth:720,maxHeight:'94%',backgroundColor:C.bg,borderRadius:16,overflow:'hidden'}}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
     <View style={[styles.actions,{justifyContent:'space-between'}]}><Title>Оформление возврата</Title><Button secondary disabled={busy} title="Назад в корзину" onPress={onClose}/></View>
     <Card>
      <Field label="Имя клиента или телефон (необязательно)" value={customer} onChange={text=>{setCustomer(text);setContactId('');resetSale();}}/>
      {selectedContact?<Label>Выбран клиент · {selectedContact.name}</Label>:contacts.map(c=><Row key={c.id} title={c.name} sub={c.phone} value="Выбрать" onPress={()=>{setCustomer(c.name);setContactId(c.id);resetSale();}}/>)}
      {!selectedContact&&query.length>0&&!contacts.length&&<Label>Контакт не найден. Можно выбрать исходную продажу по номеру.</Label>}
     </Card>
     <Card>
      <Title>Исходная продажа</Title>
      {!candidates.length&&<Label>Не найдена продажа с выбранными товарами и количеством. Проверьте корзину. Товары из разных продаж оформляются отдельно.</Label>}
      {!selectedContact&&!!candidates.length&&<Label>Выберите документ, по которому был продан товар.</Label>}
      {candidates.map(m=><Row key={m.id} title={m.documentNumber||m.title} sub={[day(new Date(m.at)),m.customerName,format(m.revenue)].filter(Boolean).join(' · ')} value={m.id===sale?.id?'Выбрана':'Выбрать'} onPress={()=>{setSaleId(m.id);setMethod(undefined);}}/>)}
     </Card>
     <Card>
      <Title>Товары к возврату</Title>
      {items.map(item=><View key={item.product.id} style={styles.documentLine}><Row title={item.product.name} value={String(item.qty)}/></View>)}
     </Card>
     {quote&&<Card>
      <Row title="Сумма возврата со скидкой" value={format(quote.amount)}/>
      {quote.debtReduction>0&&<Row title="Уменьшение долга" value={format(quote.debtReduction)}/>}
      <Row title="К возврату клиенту" value={format(quote.refund)}/>
      {quote.refund>0&&<View style={styles.actions}><Button disabled={busy} secondary={paymentMethod!=='cash'} title="Наличные" onPress={()=>setMethod('cash')}/><Button disabled={busy} secondary={paymentMethod!=='transfer'} title="Перевод" onPress={()=>setMethod('transfer')}/></View>}
     </Card>}
     {!!(error||problem)&&<Label>{error||problem}</Label>}
     {blocked&&<Label>Подключитесь к интернету и проверьте неподтверждённую операцию.</Label>}
     <Button disabled={busy||blocked||!quote} title={busy?'Сохраняем…':'Подтвердить возврат'} onPress={()=>{
      if(sale&&quote)onConfirm({type:'saleReturn',saleId:sale.id,expectedMovement:sale,expectedDebt:store.debts.find(d=>d.id===sale.debtId),lines:selection,paymentMethod,...(selectedContact?{returnContactId:selectedContact.id}:{})});
     }}/>
    </ScrollView>
   </View>
  </KeyboardAvoidingView>
 </Modal>;
}
