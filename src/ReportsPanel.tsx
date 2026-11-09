import React,{useState} from 'react';
import {Modal,Pressable,ScrollView,Text,View} from 'react-native';
import {day,storeReport,type Movement,type ReportPeriod} from './domain';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {DateTimeField} from './DateTimeField';
import {Button,Card,Label,Title,Row,Donut,useTheme} from './ui';
import {SalesLineChart} from './SalesLineChart';
import type {SalesDay} from './salesChart';
export function ReportsPanel({t,expenses,expenseBusy,onAddExpense,onEditExpense,onDeleteExpense,chart,salesDays,period,setPeriod,reportSince,reportUntil,setReportSince,setReportUntil,monthly,onExport,onExportAll}:{t:ReturnType<typeof storeReport>;expenses:Movement[];expenseBusy:boolean;onDeleteExpense:(expense:Movement)=>Promise<boolean>;onAddExpense:()=>void;onEditExpense:(expense:Movement)=>void;chart:{name:string;value:number}[];salesDays:SalesDay[];period:ReportPeriod|'custom';setPeriod:(period:ReportPeriod)=>void;reportSince:string;reportUntil:string;setReportSince:(value:string)=>void;setReportUntil:(value:string)=>void;monthly:boolean;onExport:()=>void;onExportAll:()=>void}){
 const {format}=useCurrencyDisplay();
 const {C,styles}=useTheme();
 const [summaryWidth,setSummaryWidth]=useState(0),[expensesOpen,setExpensesOpen]=useState(false);
 const [deleteId,setDeleteId]=useState('');
 const closeExpenses=()=>{setDeleteId('');setExpensesOpen(false);};
 const count=summaryWidth>=680?3:summaryWidth>=440?2:1;
 const metric=(title:string,value:number,sub:string,onPress?:()=>void)=>{
  const content=<><Text style={[styles.muted,{fontWeight:'600'}]}>{title}</Text><Text style={styles.metricValue}>{format(value)}</Text><Label>{sub}</Label></>;
  const style=[styles.metric,{flexBasis:summaryWidth?Math.floor((summaryWidth-10*(count-1))/count):220},title.startsWith('5.')&&{borderColor:C.green,backgroundColor:C.mint}];
  return onPress?<Pressable key={title} accessibilityRole="button" accessibilityLabel={title+' · '+format(value)+' · открыть историю'} style={style} onPress={onPress}>{content}</Pressable>:<View key={title} style={style}>{content}</View>;
 };
 return <>
  <Title>Стоимость товаров</Title><Label>Текущие остатки не зависят от выбранного периода; товары в корзине удаления исключены.</Label>
  <View style={styles.grid} onLayout={e=>setSummaryWidth(e.nativeEvent.layout.width)}>
   {metric('1. По продажным ценам',t.stockValue,'Остаток × цена продажи · без фильтра периода')}
   {metric('2. По закупочным ценам',t.stockCost,'Остаток × закупочная цена · без фильтра периода')}
  </View>
  <View style={[styles.actions,{justifyContent:'space-between'}]}><View style={styles.actions}>{([['day','День'],['week','Неделя'],['month','Месяц'],['year','Год']] as const).map(([value,label])=><Button key={value} secondary={period!==value} title={label} onPress={()=>setPeriod(value)}/>)}</View><Button secondary title="Экспорт периода CSV" onPress={onExport}/></View>
  <View style={[styles.actions,{alignItems:'flex-end'}]}><View style={{flex:1,minWidth:145}}><DateTimeField label="С даты" date={reportSince} time="00:00" showTime={false} onChange={setReportSince}/></View><View style={{flex:1,minWidth:145}}><DateTimeField label="По дату" date={reportUntil} time="00:00" showTime={false} onChange={setReportUntil}/></View></View>
  <Label>Период: {reportSince} — {reportUntil}</Label>
  <SalesLineChart data={salesDays} monthly={monthly}/>
  <View style={styles.grid}>
   {metric('3. Прибыль от продаж',t.grossProfit,'За выбранный период · до расходов')}
   {metric('4. Расход',t.expenses,'Нажмите, чтобы добавить расход или открыть историю',()=>setExpensesOpen(true))}
   {metric('5. Чистая прибыль',t.netProfit,'Прибыль от продаж − расходы за период')}
  </View>
  <Card><Title>Прибыль за период</Title><Row title="Выручка от продаж" value={format(t.salesRevenue)}/>{t.salesOnCredit>0&&<Row title="Продано в долг за период" value={format(t.salesOnCredit)}/>}<Row title="Прибыль от продаж" value={format(t.grossProfit)}/><Row title="Минус расходы" value={format(-t.expenses)}/><Row title="Чистая прибыль" value={format(t.netProfit)}/><Label>Продажа в долг учитывается в выручке и прибыли в день продажи. Погашение долга отражается в кассе в день оплаты.</Label></Card>
  <Modal visible={expensesOpen} transparent animationType="fade" onRequestClose={closeExpenses}>
   <View style={styles.modalScrim}><View style={{width:'100%',maxWidth:740,alignSelf:'center',maxHeight:'94%',backgroundColor:C.white,borderRadius:16,overflow:'hidden'}}>
    <ScrollView contentContainerStyle={{padding:20,gap:16}}><View style={[styles.actions,{justifyContent:'space-between'}]}><Title>Расходы и история</Title><Button secondary title="Закрыть" onPress={closeExpenses}/></View>
     <Label>{reportSince} — {reportUntil} · всего {format(t.expenses)}</Label><Button title="Добавить расход" disabled={expenseBusy} onPress={()=>{closeExpenses();onAddExpense();}}/>
     {!!chart.length&&<Card><Title>На что уходят деньги</Title><Donut data={chart}/></Card>}
     {!expenses.length&&<Label>За выбранный период расходов нет.</Label>}
     {expenses.map(m=><Card key={m.id}><Row title={m.title} sub={day(new Date(m.at))+' · '+m.category} value={format(m.expense)}/>{deleteId===m.id?<><Label>Удалить этот расход из отчёта?</Label><View style={styles.actions}><Button title="Подтвердить удаление" disabled={expenseBusy} onPress={()=>void onDeleteExpense(m).then(ok=>{if(ok)setDeleteId('');})}/><Button secondary title="Отмена" disabled={expenseBusy} onPress={()=>setDeleteId('')}/></View></>:
       <View style={styles.actions}><Button secondary title="Редактировать расход" disabled={expenseBusy} onPress={()=>{closeExpenses();onEditExpense(m);}}/><Button secondary title="Удалить расход" disabled={expenseBusy} onPress={()=>setDeleteId(m.id)}/></View>}{!!m.expenseHistory?.length&&<><Title>История изменений</Title>{m.expenseHistory.slice().reverse().map((h,i)=><Row key={i} title={h.note} sub={day(new Date(h.at))+' · изменено '+day(new Date(h.changedAt))} value={format(h.amount)}/>)}</>}</Card>)}
    </ScrollView>
   </View></View>
  </Modal>
  <Title>Журнал операций</Title><Button secondary title="Экспорт всех операций CSV" onPress={onExportAll}/>
 </>;
}
