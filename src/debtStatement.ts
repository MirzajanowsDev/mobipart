import {day,type Store} from './domain.ts';
import {contactAccount,debtHistory,type DebtAccount} from './debtAccounts.ts';

type Entry=ReturnType<typeof debtHistory>[number];
type Change=Entry&{key:string;increase:number;decrease:number;advance:number};

export function debtStatement(store:Store,account:DebtAccount,since='',until='',includeVoidedPayments=false){
 const byKey=new Map<string,Change>();
 const peer=account.contactId&&account.id===account.side+':contact:'+account.contactId
  ?contactAccount(store,account.contactId,account.side==='receivable'?'payable':'receivable'):undefined;
 const current=peer?(account.side==='receivable'?account.remaining-peer.remaining:peer.remaining-account.remaining):account.remaining;
 const history=debtHistory(store,account);
 if(peer)history.push(...debtHistory(store,peer));
 // Preserve the recorded order for operations with the same timestamp.
 const position=new Map(store.movements.map((movement,index)=>[movement.id,index]));
 for(const entry of history){
  const {movement:m,debt}=entry;
  if(m.voided&&(!includeVoidedPayments||m.kind!=='payment'))continue;
  const side=debt?.side??m.side??'receivable';
  const charged=m.customerAdvance?Math.abs(m.cash):m.kind==='sale'&&m.debtId?Math.max(0,m.revenue-m.cash):
   m.kind==='opening'||m.kind==='purchase'&&m.debtId?m.amount??debt?.total??0:0;
  const settled=m.kind==='payment'&&!m.customerAdvance?(m.goodsPayment?m.amount??0:Math.abs(m.cash)):m.kind==='return'?m.debtReduction??0:0;
  const delta=m.voided?0:(charged-settled)*(peer&&side==='payable'?-1:1);
  const increase=Math.max(0,delta),decrease=Math.max(0,-delta);
  if(!increase&&!decrease&&!m.voided)continue;
  const key=m.paymentGroupId||m.id;
  const advance=m.customerAdvance&&!m.voided?Math.abs(m.cash):0;
  const previous=byKey.get(key);
  if(previous){
   previous.increase+=increase;
   previous.decrease+=decrease;
   previous.advance+=advance;
  }else byKey.set(key,{...entry,key,increase,decrease,advance});
 }
 const changes=[...byKey.values()].sort((a,b)=>Date.parse(a.movement.at)-Date.parse(b.movement.at)
  ||(position.get(a.movement.id)??0)-(position.get(b.movement.id)??0));
 // Some migrated accounts predate the operation log.
 let balance=current-changes.reduce((sum,row)=>sum+row.increase-row.decrease,0);
 let opening=balance,increase=0,decrease=0;
 const rows=[];
 for(const row of changes){
  const date=day(new Date(row.movement.at));
  if(until&&date>until)break;
  balance+=row.increase-row.decrease;
  if(since&&date<since){opening=balance;continue;}
  increase+=row.increase;decrease+=row.decrease;
  rows.push({...row,balance});
 }
 return {opening,increase,decrease,closing:balance,current,net:!!peer,rows};
}
