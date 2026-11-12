import React,{useMemo,useRef,useState} from 'react';
import {Modal,ScrollView,View} from 'react-native';
import {contactActivity} from './contactReport';
import {day,type Contact,type Debt,type Store} from './domain';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {DateTimeField} from './DateTimeField';
import {outputDocument} from './printReceipt';
import {receiptEscape} from './receipt';
import {Button,Card,Label,Row,Title,useTheme} from './ui';

const periods=[['week','Неделя'],['month','Месяц'],['year','Год']] as const;
const dateLabel=(date:string)=>date.split('-').reverse().join('.');

export function ContactActivity({store,contact,branch,receivable,payable,onHistory,onClose}:{store:Store;contact:Contact;branch:string;receivable:number;payable:number;onHistory:(side:Debt['side'])=>void;onClose:()=>void}){
 const {C,styles}=useTheme();
 const {format}=useCurrencyDisplay();
 const today=day();
 const [period,setPeriod]=useState<(typeof periods)[number][0]>('month'),[anchor,setAnchor]=useState(today);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 const report=useMemo(()=>contactActivity(store,contact.id,period,anchor,today),[store,contact.id,period,anchor,today]);
 const totals=[['Продажи',report.totals.sales],['Возвраты',report.totals.returns],['Получено денег',report.totals.received],['Выплачено денег',report.totals.paid]] as const;
 const dates=dateLabel(report.since)+' — '+dateLabel(report.until);
 const title='Сводка операций · '+contact.name;
 async function output(mode:'print'|'share'){
  if(lock.current)return;
  lock.current=true;setBusy(true);setError('');
  const e=receiptEscape;
  const html=`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${e(title)}</title><style>
  @page{size:A4 portrait;margin:14mm 10mm}body{margin:0;font:10pt Arial,sans-serif;color:#20263d}h1{font-size:17pt}
  table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{padding:5px 7px;border-bottom:1px solid #aeb7c4;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group}th{background:#eef0ff}tr{break-inside:avoid}.num{width:22%;text-align:right}
  </style></head><body><h1>${e(title)}</h1><p>${e([store.name,branch,dates].filter(Boolean).join(' · '))}</p>
  <table><tbody>${totals.map(([label,value])=>`<tr class="total"><td>${label}</td><td class="num">${e(format(value))}</td></tr>`).join('')}</tbody></table>
  <table><thead><tr><th>Дата и операция</th><th class="num">Сумма</th><th class="num">Движение денег</th></tr></thead><tbody>
  ${report.entries.map(item=>`<tr><td>${dateLabel(item.date)} · ${e(item.title)}</td><td class="num">${e(format(item.amount))}</td><td class="num">${e(format(item.cash))}</td></tr>`).join('')}
  </tbody></table>${report.entries.length?'':'<p>За этот период операций нет.</p>'}</body></html>`;
  try{await outputDocument(html,title,mode);}
  catch(cause){setError(cause instanceof Error?cause.message:'Не удалось открыть документ.');}
  finally{lock.current=false;setBusy(false);}
 }
 return <Modal visible transparent animationType="fade" onRequestClose={()=>{if(!busy)onClose();}}>
  <View style={styles.modalScrim}><View style={{width:'100%',maxWidth:760,maxHeight:'92%',backgroundColor:C.bg,borderRadius:16,overflow:'hidden'}}>
   <View style={[styles.header,{justifyContent:'space-between'}]}><Title>Сводка операций</Title><Button secondary disabled={busy} title="Закрыть сводку" onPress={onClose}/></View>
   <ScrollView style={{flexShrink:1}} contentContainerStyle={styles.content}>
    <View style={{gap:4}}><Title>{contact.name}</Title><Label>{contact.phone||'Телефон не указан'}</Label>{!!contact.note&&<Label>{contact.note}</Label>}</View>
    <Card><Title>Долги</Title><Row title="Нам должен" sub="Открыть историю" value={format(receivable)} onPress={()=>onHistory('receivable')}/><Row title="Мы должны" sub="Открыть историю" value={format(payable)} onPress={()=>onHistory('payable')}/></Card>
    <Title>Операции</Title>
    <View style={styles.actions}>{periods.map(([value,label])=><Button key={value} secondary={period!==value} title={label} onPress={()=>setPeriod(value)}/>)}</View>
    <DateTimeField label="Дата внутри периода" date={anchor} time="12:00" showTime={false} onChange={date=>setAnchor(date)}/>
    <Label>{dates} · Операций: {report.entries.length}</Label>
    <Card>{totals.map(([label,value])=><Row key={label} title={label} value={format(value)}/>)}</Card>
    {report.entries.map(item=><Row key={item.id} title={item.title} sub={dateLabel(item.date)+' · Движение денег: '+format(item.cash)} value={format(item.amount)}/>)}
    {!report.entries.length&&<Label>За этот период операций нет.</Label>}
    {!!error&&<Label>{error}</Label>}
   </ScrollView>
   <View style={[styles.actions,{padding:12}]}><Button disabled={busy} title="Печать A4" onPress={()=>void output('print')}/><Button secondary disabled={busy} title="Поделиться PDF" onPress={()=>void output('share')}/></View>
  </View></View>
 </Modal>;
}
