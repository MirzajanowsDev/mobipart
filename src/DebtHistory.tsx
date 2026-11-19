import React,{useMemo} from 'react';
import {Modal,Pressable,ScrollView,Text,View} from 'react-native';
import {hasSaleDocument} from './receipt';
import type {Debt,Movement,Store} from './domain';
import {day,movementDisplayTitle} from './domain';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {contactAccount,debtAccounts,debtHistory} from './debtAccounts';
import {Button,Card,Icon,Label,Row,Title,useTheme} from './ui';

type Props={store:Store;accountId:string;paymentsOnly?:boolean;admin:boolean;busy:boolean;onClose:()=>void;onPayment:(d:Debt)=>void;onSale:(contactId:string)=>void;onAdd:(contactId:string,side:Debt['side'])=>void;onEditDebt:(d:Debt)=>void;onEditPayment:(m:Movement)=>void;onEditSale:(m:Movement)=>void;onDocument:(m:Movement)=>void;onReturn:(m:Movement)=>void;onDelete:(m:Movement,d?:Debt)=>void};
export function DebtHistory({store,accountId,paymentsOnly=false,admin,busy,onClose,onPayment,onSale,onAdd,onEditDebt,onEditPayment,onEditSale,onDocument,onReturn,onDelete}:Props){
 const {format}=useCurrencyDisplay();
 const {C,styles}=useTheme();
 const account=useMemo(()=>{
  const found=debtAccounts(store).find(a=>a.id===accountId);if(found)return found;
  const [side,type,...id]=accountId.split(':');
  return type==='contact'&&(side==='receivable'||side==='payable')?contactAccount(store,id.join(':'),side):undefined;
 },[store,accountId]);
 const history=useMemo(()=>{const entries=account?debtHistory(store,account):[];return paymentsOnly?entries.filter(entry=>entry.movement.kind==='payment'):entries;},[store,account,paymentsOnly]);
 return <Modal visible transparent animationType="fade" onRequestClose={onClose}><View style={styles.modalScrim}><View style={{backgroundColor:C.bg,borderRadius:20,maxHeight:'92%',overflow:'hidden'}}>
  <View style={[styles.header,{paddingTop:12}]}><View style={{flex:1,minWidth:0,gap:4}}><Title>{paymentsOnly?'История оплат':account?.name||'История долгов'}</Title><Label>{paymentsOnly?account?.name:account?.side==='payable'?'Мы должны':'Нам должны'}</Label></View><Pressable accessibilityRole="button" accessibilityLabel="Закрыть историю долгов" onPress={onClose} style={styles.calendarNav}><Icon name="close"/></Pressable></View>
  <ScrollView style={{flexShrink:1}} contentContainerStyle={styles.content}>
   {!account?<Label>Долги не найдены.</Label>:<>
    {!paymentsOnly&&<><Card><Row title="Начислено долгов" value={format(account.total)}/><Row title="Погашено" value={format(account.paid)}/><Row title="Общий остаток долга" value={format(account.remaining)}/><Label>Начальный долг и долги по всем документам этого контакта.</Label>{!account.debts.some(d=>d.supplierId)&&<Button disabled={busy} secondary title="Добавить начальный долг" onPress={()=>onAdd(account.contactId,account.side)}/>}{account.contactId&&account.side==='receivable'&&<Button disabled={busy} secondary title="Новая продажа этому клиенту" onPress={()=>onSale(account.contactId)}/>}</Card>
    <Title>Долги и оплата</Title>{account.debts.map(d=><Card key={d.id}><Row title={d.source} sub={'Срок: '+d.due} value={format(d.total-d.paid)}/><Text style={{color:d.total<=d.paid?C.green:d.due<day()?C.red:C.muted,fontWeight:'600'}}>{d.total<=d.paid?'Погашен':d.due<day()?'Просрочен':'Ожидает оплаты'}</Text><Label>Начислено: {format(d.total)} · погашено: {format(d.paid)}</Label>{d.total>d.paid?<Button disabled={busy} title={d.side==='receivable'?'Принять оплату':'Оплатить долг'} onPress={()=>onPayment(d)}/>:<Label>Полностью погашен</Label>}{admin&&!d.supplierId&&<Button disabled={busy} secondary title="Изменить долг / контакт" onPress={()=>onEditDebt(d)}/>}</Card>)}
    </>}
    {!paymentsOnly&&<Title>История операций</Title>}{!history.length&&<Label>{paymentsOnly?'Оплат пока нет.':'Для этого контакта нет сохранённых операций.'}</Label>}{history.map(({movement:m,amount,debt})=><Card key={m.id}><Row title={m.kind==='payment'?'Погашение долга':m.kind==='opening'?'Начальный долг':movementDisplayTitle(m)} sub={new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Bishkek',dateStyle:'short',timeStyle:'short'}).format(new Date(m.at))} value={format(amount)}/><Label>{m.voided?'Аннулировано':m.kind==='payment'?'Оплата: '+(m.paymentMethod==='transfer'?'перевод':'наличные'):m.kind==='opening'?'Начальный долг':debt?'Начислено в долг':'Оплачено'}{debt?' · '+debt.source:''}</Label>{m.kind==='sale'&&<Label>Сумма продажи: {format(m.revenue)} · получено при продаже: {format(m.cash)} · долг по продаже: {format(m.revenue-m.cash)}</Label>}{m.kind==='sale'&&!m.voided&&<Button disabled={busy} secondary title="Возврат товара" onPress={()=>onReturn(m)}/>}{m.kind==='return'&&<Label>Возвращено денег: {format(-m.cash)} · долг уменьшен: {format(m.debtReduction||0)}</Label>}{hasSaleDocument(m)&&<Button disabled={busy} secondary title="Открыть документ" onPress={()=>onDocument(m)}/>}{!m.voided&&admin&&<>
     {m.kind==='opening'&&debt&&<Button disabled={busy} secondary title="Изменить начисление" onPress={()=>onEditDebt(debt)}/>}
     {m.kind==='payment'&&<Button disabled={busy} secondary title="Изменить платёж" onPress={()=>onEditPayment(m)}/>}
     {m.kind==='sale'&&<Button disabled={busy} secondary title="Изменить продажу" onPress={()=>onEditSale(m)}/>}
     {['opening','payment','sale'].includes(m.kind)&&<Button disabled={busy} secondary title="Аннулировать операцию" onPress={()=>onDelete(m,debt)}/>}
    </>}{!m.voided&&!admin&&m.kind==='sale'&&<><Button disabled={busy} secondary title="Изменить продажу" onPress={()=>onEditSale(m)}/><Button disabled={busy} secondary title="Аннулировать операцию" onPress={()=>onDelete(m,debt)}/></>}</Card>)}
   </>}
  </ScrollView>
 </View></View></Modal>;
}
