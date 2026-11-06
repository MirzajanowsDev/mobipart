import React,{useState} from 'react';
import {Modal,Pressable,ScrollView,Text,View} from 'react-native';
import {day,format,storeReport,type Movement} from './domain';
import {Button,Card,Label,Title,Row,Donut,useTheme} from './ui';
import {SalesLineChart} from './SalesLineChart';
import type {SalesDay} from './salesChart';
export function ReportsPanel({t,expenses,onAddExpense,onEditExpense,chart,salesDays,period,setPeriod,reportSince,today,onExport}:{t:ReturnType<typeof storeReport>;expenses:Movement[];onAddExpense:()=>void;onEditExpense:(expense:Movement)=>void;chart:{name:string;value:number}[];salesDays:SalesDay[];period:'week'|'month';setPeriod:(period:'week'|'month')=>void;reportSince:string;today:string;onExport:()=>void}){
 const {C,styles}=useTheme();
 const [summaryWidth,setSummaryWidth]=useState(0),[expensesOpen,setExpensesOpen]=useState(false);
 const count=summaryWidth>=680?3:summaryWidth>=440?2:1;
 const metric=(title:string,value:number,sub:string,onPress?:()=>void)=>{
  const content=<><Text style={[styles.muted,{fontWeight:'600'}]}>{title}</Text><Text style={styles.metricValue}>{format(value)}</Text><Label>{sub}</Label></>;
  const style=[styles.metric,{flexBasis:summaryWidth?Math.floor((summaryWidth-10*(count-1))/count):220},title.startsWith('5.')&&{borderColor:C.green,backgroundColor:C.mint}];
  return onPress?<Pressable key={title} accessibilityRole="button" accessibilityLabel={title+' · '+format(value)+' · открыть историю'} style={style} onPress={onPress}>{content}</Pressable>:<View key={title} style={style}>{content}</View>;
 };
 return <>
  <Title>Стоимость товаров</Title><Label>Текущие остатки. Эти две суммы не зависят от недели или месяца; товары в корзине удаления исключены.</Label>
  <View style={styles.grid} onLayout={e=>setSummaryWidth(e.nativeEvent.layout.width)}>
   {metric('1. По продажным ценам',t.stockValue,'Остаток × цена продажи · без фильтра периода')}
   {metric('2. По закупочным ценам',t.stockCost,'Остаток × закупочная цена · без фильтра периода')}
  </View>
  <View style={[styles.actions,{justifyContent:'space-between'}]}><View style={styles.actions}><Button secondary={period!=='week'} title="Неделя" onPress={()=>setPeriod('week')}/><Button secondary={period!=='month'} title="Месяц" onPress={()=>setPeriod('month')}/></View><Button secondary title="Экспорт CSV" onPress={onExport}/></View>
  <Label>{period==='week'?'Последние 7 дней':'С начала месяца'} · {reportSince} — {today}</Label>
  <SalesLineChart data={salesDays}/>
  <View style={styles.grid}>
   {metric('3. Прибыль от продаж',t.grossProfit,'За выбранный период · до расходов')}
   {metric('4. Расход',t.expenses,'Нажмите, чтобы добавить расход или открыть историю',()=>setExpensesOpen(true))}
   {metric('5. Чистая прибыль',t.netProfit,'Прибыль от продаж − расходы за период')}
  </View>
  <Card><Title>Прибыль за период</Title><Row title="Прибыль от продаж" value={format(t.grossProfit)}/><Row title="Минус расходы" value={format(-t.expenses)}/><Row title="Чистая прибыль" value={format(t.netProfit)}/><Label>Прибыль учитывает полученные оплаты за вычетом закупочной стоимости оплаченной части продажи. Погашение долга по продаже учитывается в дату оплаты.</Label>{t.openingDebtReceived>0&&<Label>Оплаты начальных долгов {format(t.openingDebtReceived)} не включены в прибыль: для них нет сохранённой себестоимости.</Label>}</Card>
  <Modal visible={expensesOpen} transparent animationType="fade" onRequestClose={()=>setExpensesOpen(false)}>
   <View style={styles.modalScrim}><View style={{width:'100%',maxWidth:740,alignSelf:'center',maxHeight:'94%',backgroundColor:C.white,borderRadius:16,overflow:'hidden'}}>
    <ScrollView contentContainerStyle={{padding:20,gap:16}}><View style={[styles.actions,{justifyContent:'space-between'}]}><Title>Расходы и история</Title><Button secondary title="Закрыть" onPress={()=>setExpensesOpen(false)}/></View>
     <Label>{reportSince} — {today} · всего {format(t.expenses)}</Label><Button title="Добавить расход" onPress={()=>{setExpensesOpen(false);onAddExpense();}}/>
     {!!chart.length&&<Card><Title>На что уходят деньги</Title><Donut data={chart}/></Card>}
     {!expenses.length&&<Label>За выбранный период расходов нет.</Label>}
     {expenses.map(m=><Card key={m.id}><Row title={m.title} sub={day(new Date(m.at))+' · '+m.category} value={format(m.expense)}/><Button secondary title="Редактировать расход" onPress={()=>{setExpensesOpen(false);onEditExpense(m);}}/>{!!m.expenseHistory?.length&&<><Title>История изменений</Title>{m.expenseHistory.slice().reverse().map((h,i)=><Row key={i} title={h.note} sub={day(new Date(h.at))+' · изменено '+day(new Date(h.changedAt))} value={format(h.amount)}/>)}</>}</Card>)}
    </ScrollView>
   </View></View>
  </Modal>
  <Title>Журнал операций</Title><Button secondary title="Экспорт всех операций CSV" onPress={onExport}/>
 </>;
}
