import {day,movementDisplayTitle,reportPeriodBounds,type Movement,type ReportPeriod,type Store} from './domain.ts';

export function contactActivity(store:Store,contactId:string,period:Exclude<ReportPeriod,'day'>,anchor:string,today=day()){
 const {since,until}=reportPeriodBounds(period,anchor,today);
 const debts=new Map(store.debts.map(debt=>[debt.id,debt]));
 const sales=new Map(store.movements.filter(m=>m.kind==='sale').map(m=>[m.id,m]));
 const linkedContact=(m:Movement)=>m.contactId||(m.debtId&&debts.get(m.debtId)?.contactId)||'';
 const entries=store.movements.flatMap(m=>{
  if(m.voided||!['sale','return','payment','opening','purchase'].includes(m.kind))return [];
  const original=m.saleId?sales.get(m.saleId):undefined;
  if((linkedContact(m)||(original&&linkedContact(original)))!==contactId)return [];
  const date=day(new Date(m.at));
  if(date<since||date>until)return [];
  const amount=m.kind==='sale'||m.kind==='return'?m.revenue:
   m.kind==='payment'?Math.abs(m.cash):m.kind==='purchase'&&m.lines?.length?
    m.lines.reduce((sum,line)=>sum+line.qty*line.price,0):m.amount??0;
  return [{id:m.id,at:m.at,date,kind:m.kind,title:movementDisplayTitle(m),amount,cash:m.cash}];
 }).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
 const totals=entries.reduce((sum,item)=>({
  sales:sum.sales+(item.kind==='sale'?item.amount:0),
  returns:sum.returns+(item.kind==='return'?-item.amount:0),
  received:sum.received+Math.max(0,item.cash),
  paid:sum.paid+Math.max(0,-item.cash),
 }),{sales:0,returns:0,received:0,paid:0});
 return {since,until,entries,totals};
}
