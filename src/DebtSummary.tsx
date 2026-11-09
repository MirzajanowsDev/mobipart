import React,{useState} from 'react';
import {Modal,ScrollView,View} from 'react-native';
import {debtAccounts} from './debtAccounts';
import type {Store} from './domain';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {receiptDate,receiptEscape} from './receipt';
import {outputDocument} from './printReceipt';
import {Button,Card,Label,Row,Title,useTheme} from './ui';

export function DebtSummary({store,branch,onClose}:{store:Store;branch:string;onClose:()=>void}){
 const {C,styles}=useTheme();
 const {format}=useCurrencyDisplay();
 const [snapshot]=useState(()=>{
  const accounts=debtAccounts(store).filter(account=>account.remaining>0);
  return {
   at:receiptDate(new Date().toISOString()),
   sections:([
    ['receivable','Нам должны'],['payable','Мы должны'],
   ] as const).map(([side,title])=>{
    const rows=accounts.filter(account=>account.side===side).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
    return {title,rows,total:rows.reduce((sum,account)=>sum+account.remaining,0)};
   }),
  };
 });
 const [working,setWorking]=useState(false),[error,setError]=useState('');
 const title='Сводка долгов';
 const subtitle=[store.name,branch,snapshot.at].filter(Boolean).join(' · ');
 async function output(mode:'print'|'share'){
  if(working)return;
  setWorking(true);setError('');
  const e=receiptEscape;
  const html=`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${title}</title><style>
   @page{size:A4 portrait;margin:14mm 10mm}body{margin:0;font:10pt Arial,sans-serif;color:#20263d}h1{font-size:18pt}h2{font-size:12pt;break-after:avoid}
   table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{padding:5px 7px;border-bottom:1px solid #aeb7c4;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group}th{background:#eef0ff}tr{break-inside:avoid}.num{width:30%;text-align:right}.total{font-weight:bold}
   </style></head><body><h1>${title}</h1><p>${e(subtitle)}</p>${snapshot.sections.map(section=>`
    <h2>${section.title}</h2><table><thead><tr><th>Имя</th><th class="num">Остаток</th></tr></thead><tbody>
    ${section.rows.map(account=>`<tr><td>${e(account.name)}</td><td class="num">${e(format(account.remaining))}</td></tr>`).join('')}
    <tr class="total"><td>Итого</td><td class="num">${e(format(section.total))}</td></tr></tbody></table>`).join('')}</body></html>`;
  try{await outputDocument(html,title,mode);}
  catch(cause){setError(cause instanceof Error?cause.message:'Не удалось открыть документ.');}
  finally{setWorking(false);}
 }
 return <Modal visible transparent animationType="fade" onRequestClose={()=>{if(!working)onClose();}}>
  <View style={styles.modalScrim}><View style={{width:'100%',maxWidth:740,maxHeight:'92%',backgroundColor:C.bg,borderRadius:16,overflow:'hidden'}}>
   <View style={[styles.header,{justifyContent:'space-between'}]}><Title>{title}</Title><Button secondary disabled={working} title="Закрыть сводку" onPress={onClose}/></View>
   <ScrollView style={{flexShrink:1}} contentContainerStyle={styles.content}>
    <Label>{subtitle}</Label>
    {snapshot.sections.map(section=><Card key={section.title}>
     <Title>{section.title}</Title>
     {section.rows.map(account=><Row key={account.id} title={account.name} value={format(account.remaining)}/>)}
     {!section.rows.length&&<Label>Нет непогашенных долгов.</Label>}
     <Row title="Итого" value={format(section.total)}/>
    </Card>)}
    {!!error&&<Label>{error}</Label>}
   </ScrollView>
   <View style={[styles.actions,{padding:12}]}><Button disabled={working} title="Печать A4" onPress={()=>void output('print')}/><Button secondary disabled={working} title="Поделиться PDF" onPress={()=>void output('share')}/></View>
  </View></View>
 </Modal>;
}
