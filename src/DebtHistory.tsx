import React,{useMemo,useState} from 'react';
import {Modal,Pressable,ScrollView,View,useWindowDimensions} from 'react-native';
import {Text} from './InterfaceTypography';
import {DateTimeField} from './DateTimeField';
import {hasSaleDocument} from './receipt';
import {day,movementDisplayTitle,type Debt,type Movement,type Store} from './domain';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {customerForAdvance,findDebtAccount} from './debtAccounts';
import {debtStatement} from './debtStatement';
import {ActionMenu,Button,Card,Icon,Label,Row,Title,useTheme} from './ui';

type Props={store:Store;accountId:string;branchAccount?:{name:string;side:Debt['side'];onOpening?:()=>void};admin:boolean;busy:boolean;onClose:()=>void;onPayment:(accountId:string)=>void;onSale:(contactId:string)=>void;onAdd:(contactId:string,side:Debt['side'])=>void;onEditDebt:(d:Debt)=>void;onEditPayment:(m:Movement)=>void;onEditSale:(m:Movement)=>void;onDocument:(m:Movement)=>void;onReturn:(m:Movement)=>void;onDelete:(m:Movement,d?:Debt)=>void};
const timeFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Bishkek',dateStyle:'short',timeStyle:'short'});

export function DebtHistory({store,accountId,branchAccount,admin,busy,onClose,onPayment,onSale,onAdd,onEditDebt,onEditPayment,onEditSale,onDocument,onReturn,onDelete}:Props){
 const {currency,amount,format}=useCurrencyDisplay();
 const {C,styles}=useTheme();
 const {width}=useWindowDimensions();
 const [range,setRange]=useState<{since:string;until:string}>();
 const [expanded,setExpanded]=useState('');
 const [datesOpen,setDatesOpen]=useState(false);
 const account=useMemo(()=>findDebtAccount(store,accountId)??(branchAccount?{
  id:accountId,name:branchAccount.name,side:branchAccount.side,contactId:'',debts:[],total:0,paid:0,remaining:0,
 }:undefined),[store,accountId,branchAccount]);
 const statement=useMemo(()=>account?debtStatement(store,account,range?.since,range?.until,true):undefined,[store,account,range]);
 const today=day();
 const compact=width<600;
 const mobileBranch=compact&&!!branchAccount;
 const moneyColumns=compact?100:114;
 const cell={borderLeftWidth:1,borderLeftColor:C.line,width:moneyColumns,fontSize:compact?11:14,
  paddingHorizontal:compact?3:6,paddingVertical:10,textAlign:'right' as const,fontVariant:['tabular-nums' as const],color:C.ink};
 const rowStyle={flexDirection:'row' as const,alignItems:'stretch' as const,borderBottomWidth:1,borderBottomColor:C.line};
 // Keep ScrollView's horizontal overflow so touch scrolling works on web.
 const tableStyle={borderWidth:1,borderColor:C.line,borderRadius:12};
 const closingStyle={flexDirection:'row' as const,alignItems:'center' as const,justifyContent:'space-between' as const,
  gap:10,paddingHorizontal:14,paddingVertical:13,borderTopWidth:1,borderTopColor:C.line,backgroundColor:C.bg};
 const cellAmount=(value:number)=>mobileBranch
  ?amount(value).toLocaleString('ru-RU',{minimumFractionDigits:currency==='USD'?2:0,maximumFractionDigits:2})
  :format(value);
 const operations=(movement:Movement,debt?:Debt)=><View style={styles.actions}>
  {movement.kind==='sale'&&<Button disabled={busy} secondary title="Возврат товара" onPress={()=>onReturn(movement)}/>}
  {hasSaleDocument(movement)&&<Button disabled={busy} secondary title="Открыть документ" onPress={()=>onDocument(movement)}/>}
  {movement.kind==='sale'&&!movement.documentHidden&&<Button disabled={busy} secondary title="Изменить продажу" onPress={()=>onEditSale(movement)}/>}
  {admin&&!movement.goodsTransferId&&movement.kind==='opening'&&debt&&<Button disabled={busy} secondary title="Изменить начисление" onPress={()=>onEditDebt(debt)}/>}
  {admin&&!movement.goodsTransferId&&movement.kind==='payment'&&!movement.paymentGroupId&&<Button disabled={busy} secondary title="Изменить платёж" onPress={()=>onEditPayment(movement)}/>}
  {admin&&hasSaleDocument(movement)&&<Button disabled={busy} secondary title="Удалить документ" onPress={()=>onDelete(movement,debt)}/>}
  {admin&&!movement.goodsTransferId&&(movement.kind==='opening'||movement.kind==='payment')&&<Button disabled={busy} secondary title={movement.paymentGroupId?'Аннулировать общую оплату':'Аннулировать операцию'} onPress={()=>onDelete(movement,debt)}/>}
 </View>;

 function renderTable(rows:NonNullable<typeof statement>['rows']){
  const content=<View style={{flex:1,minWidth:Math.max(510,Math.min(width-64,890))}}>
   <View style={[rowStyle,{backgroundColor:C.mint}]}>
    <Text style={[styles.bold,{flex:1,paddingHorizontal:mobileBranch?6:10,paddingVertical:10}]}>Операция</Text>
    <Text style={[cell,{fontWeight:'700'}]}>{mobileBranch?width<350?'Начисл.':'Начислено':'Увеличение'}</Text><Text style={[cell,{fontWeight:'700'}]}>{mobileBranch?'Погашено':'Уменьшение'}</Text><Text style={[cell,{fontWeight:'700'}]}>Остаток</Text>
   </View>
   {rows.map(row=>{
    const m=row.movement;
    const title=m.goodsTransferId?m.title:m.kind==='payment'?(m.customerAdvance?(m.voided?'Аванс клиента':'Оплата клиента · аванс'):m.paymentGroupId?'Общая оплата':'Погашение долга'):m.kind==='opening'?'Начальный долг':movementDisplayTitle(m);
    const actionable=!branchAccount&&!m.voided&&!m.goodsTransferId&&(m.kind==='sale'||admin&&(m.kind==='payment'||m.kind==='opening'));
    return <View key={row.key}>
     <Pressable accessibilityRole={actionable?'button':undefined} accessibilityState={actionable?{expanded:expanded===row.key}:undefined} disabled={!actionable}
      onPress={()=>setExpanded(current=>current===row.key?'':row.key)} style={rowStyle}>
      <View style={{flex:1,minWidth:0,paddingHorizontal:mobileBranch?6:10,paddingVertical:8,gap:3}}>
       <Text style={styles.bold}>{title}{m.voided?' · Аннулирована':''}</Text><Label>{timeFormat.format(new Date(m.at))}{m.kind==='payment'&&!m.goodsPayment?' · '+(m.paymentMethod==='transfer'?'Перевод':'Наличные'):''}</Label>
       {!!m.paymentNote&&<Label>{m.paymentNote}</Label>}
       {row.advance>0&&<Label>В аванс {format(row.advance)}</Label>}
      </View>
      <Text style={cell}>{row.increase?cellAmount(row.increase):'—'}</Text><Text style={cell}>{row.decrease?cellAmount(row.decrease):'—'}</Text><Text style={[cell,{fontWeight:'700'}]}>{cellAmount(row.balance)}</Text>
     </Pressable>
     {expanded===row.key&&actionable&&<View style={{padding:10,borderBottomWidth:1,borderBottomColor:C.line}}>{operations(m,row.debt)}</View>}
    </View>;
       })}
  </View>;
  return <View style={{minWidth:0,width:'100%',gap:4}}>
   {compact&&<Label>Смахните таблицу влево, чтобы увидеть остаток.</Label>}<ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator persistentScrollbar accessibilityLabel="Столбцы ведомости расчётов" style={tableStyle} contentContainerStyle={{flexGrow:1}}>{content}</ScrollView></View>;
 }

 return <Modal visible transparent animationType="fade" onRequestClose={onClose}><View style={[styles.modalScrim,mobileBranch&&{padding:12}]}>
  <View style={{width:'100%',maxWidth:960,alignSelf:'center',backgroundColor:C.bg,borderRadius:20,maxHeight:'92%',overflow:'hidden'}}>
   <View style={[styles.header,{paddingTop:12},mobileBranch&&{paddingHorizontal:14,paddingBottom:10}]}>
    <View style={{flex:1,minWidth:0,gap:4}}><Title>Ведомость расчётов</Title><Label>{account?.name}{account?' · '+(account.side==='payable'?'Мы должны':'Нам должны'):''}</Label></View>
    <Pressable accessibilityRole="button" accessibilityLabel="Закрыть ведомость" onPress={onClose} style={styles.calendarNav}><Icon name="close"/></Pressable>
   </View>
   <ScrollView style={{flexShrink:1}} contentContainerStyle={[styles.content,mobileBranch&&{paddingHorizontal:12,paddingVertical:10,gap:8}]}>
    {!account||!statement?<Label>Долги не найдены.</Label>:<>
     {!mobileBranch&&<Card>
      <Row title={statement.net?(statement.current<0?'Мы должны':statement.current>0?'Нам должны':'Остаток'):'Общий остаток'} value={format(Math.abs(statement.current))}/>
      {branchAccount?.onOpening&&<Button secondary disabled={busy} title="Добавить начальный долг" onPress={branchAccount.onOpening}/>}
      {(!branchAccount||admin&&account.side==='payable')&&(account.remaining>0||!!customerForAdvance(store,account.id))&&
       <Button disabled={busy} title={branchAccount?'Заявка на оплату':account.side==='receivable'?'Принять оплату':'Оплатить долг'} onPress={()=>onPayment(account.id)}/>}
     </Card>}
     {mobileBranch&&<View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}}>
      <Pressable accessibilityRole="button" accessibilityState={{expanded:datesOpen}} onPress={()=>setDatesOpen(open=>!open)}
       style={{minHeight:38,justifyContent:'center',flexShrink:1}}>
       <Text style={[styles.bold,{color:C.green}]}>{datesOpen?'Свернуть период':range?range.since+' — '+range.until:'Период · Все даты'}</Text>
      </Pressable>
      {branchAccount?.onOpening?<ActionMenu compact ellipsis accessibilityLabel="Действия ведомости"
       items={[{icon:'plus',label:'Добавить начальный долг',disabled:busy,onPress:branchAccount.onOpening}]}/>
       :branchAccount?.side==='payable'&&admin&&account.remaining>0?<ActionMenu compact ellipsis accessibilityLabel="Действия ведомости"
        items={[{icon:'check',label:'Заявка на оплату',disabled:busy,onPress:()=>onPayment(account.id)}]}/>:null}
     </View>}
     {(!mobileBranch||datesOpen)&&<View style={[styles.actions,{alignItems:'flex-end'}]}>
      <View style={{flex:1,minWidth:116}}><DateTimeField label="С даты" date={range?.since||today.slice(0,8)+'01'} time="00:00" showTime={false} onChange={since=>setRange(current=>({since,until:current&&current.until>=since?current.until:today>=since?today:since}))}/></View>
      <View style={{flex:1,minWidth:116}}><DateTimeField label="По дату" date={range?.until||today} time="00:00" showTime={false} onChange={until=>setRange(current=>({until,since:current&&current.since<=until?current.since:until.slice(0,8)+'01'}))}/></View>
      <Button secondary={!!range} title="Все даты" onPress={()=>setRange(undefined)}/>
     </View>}
     {mobileBranch?<View style={{flexDirection:'row',justifyContent:'space-between',gap:6,paddingVertical:4}}>
      <Label>Остаток на начало</Label><Label>{format(statement.opening)}</Label>
     </View>:<Row title="Остаток на начало" value={format(statement.opening)}/>}
     {renderTable(statement.rows)}

     {!statement.rows.length&&<Label>Нет движений долга за выбранный период.</Label>}
     {!mobileBranch&&<Row title="Остаток на конец" value={format(statement.closing)}/>}
     <View style={styles.actions}>
      {!branchAccount&&!account.debts.some(d=>d.supplierId||d.branchPeerId)&&<Button disabled={busy} secondary title="Добавить начальный долг" onPress={()=>onAdd(account.contactId,account.side)}/>}
      {account.contactId&&account.side==='receivable'&&<Button disabled={busy} secondary title="Новая продажа" onPress={()=>onSale(account.contactId)}/>}
     </View>
    </>}
   </ScrollView>
   {mobileBranch&&statement&&<View style={closingStyle}>
    <Text style={styles.bold}>Остаток на конец</Text>
    <Text style={[styles.bold,{color:C.green,textAlign:'right',flexShrink:1}]}>{format(statement.closing)}</Text>
   </View>}
  </View>
 </View></Modal>;
}
