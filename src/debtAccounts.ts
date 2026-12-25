import type {Contact,Debt,Movement,Store} from './domain';

export function saleCustomer(contacts:Contact[],contactId:string,customerName:string){
 const contact=contacts.find(c=>c.id===contactId&&!c.archived);
 if(contactId&&!contact)throw Error('Выбранный контакт не найден. Выберите клиента заново.');
 const name=(contact?.name??customerName).trim();
 if(!name)throw Error('Выберите контакт или укажите имя покупателя.');
 return {contactId:contact?.id||'',customerName:name};
}

export type DebtAccount={id:string;name:string;contactId:string;side:Debt['side'];debts:Debt[];total:number;paid:number;remaining:number};
export type DebtOrder='balance'|'alphabetical';
const debtNameOrder=new Intl.Collator('ru',{numeric:true,sensitivity:'base'});
export function orderDebtAccounts(accounts:DebtAccount[],order:DebtOrder):DebtAccount[]{
 return [...accounts].sort((a,b)=>(order==='balance'?b.remaining-a.remaining:0)||debtNameOrder.compare(a.name,b.name)||debtNameOrder.compare(a.id,b.id));
}

export const debtAccountId=(d:Pick<Debt,'id'|'contactId'|'side'|'supplierId'|'branchPeerId'>)=>d.side+':'+(d.branchPeerId?'branch:'+d.branchPeerId:d.supplierId?'supplier:'+d.supplierId:d.contactId?'contact:'+d.contactId:'debt:'+d.id);
export function debtAccounts(store:Store):DebtAccount[]{
 const accounts=new Map<string,DebtAccount>(),contacts=new Map(store.contacts.map(c=>[c.id,c]));
 const suppliers=new Map((store.suppliers||[]).map(s=>[s.id,s]));
 for(const d of store.debts){
  const id=debtAccountId(d);
  let account=accounts.get(id);
  if(!account){account={id,name:(d.supplierId?suppliers.get(d.supplierId)?.name:contacts.get(d.contactId)?.name)||d.customerName||'Без контакта',contactId:d.contactId,side:d.side,debts:[],total:0,paid:0,remaining:0};accounts.set(id,account);}
  account.debts.push(d);account.total+=d.total;account.paid+=d.paid;account.remaining+=d.total-d.paid;
 }
 return [...accounts.values()];
}
export function contactAccount(store:Store,contactId:string,side:Debt['side']):DebtAccount{
 const id=side+':contact:'+contactId;
 return debtAccounts(store).find(a=>a.id===id)||{id,name:store.contacts.find(c=>c.id===contactId)?.name||'Контакт',contactId,side,debts:[],total:0,paid:0,remaining:0};
}
export function debtHistory(store:Store,account:DebtAccount):{movement:Movement;amount:number;debt?:Debt}[]{
 const debts=new Map(account.debts.map(d=>[d.id,d]));
 const allDebts=new Map(store.debts.map(d=>[d.id,d]));
 return store.movements.flatMap(m=>{
  const d=m.debtId?debts.get(m.debtId):undefined;
  const linked=m.debtId?allDebts.get(m.debtId):undefined;
  const matchesContact=account.contactId&&(m.contactId||linked?.contactId)===account.contactId&&(m.side||linked?.side||'receivable')===account.side;
  return (d||matchesContact)&&['opening','sale','return','payment','purchase'].includes(m.kind)?[{movement:m,amount:m.kind==='return'?-m.revenue:m.kind==='payment'?(m.goodsPayment?m.amount??0:Math.abs(m.cash)):m.kind==='sale'?m.revenue:m.amount??d?.total??0,debt:d}]:[];
 }).sort((a,b)=>Date.parse(b.movement.at)-Date.parse(a.movement.at));
}

export function accountPaymentDebts(store:Store,accountId:string):Debt[]{
 const origins=new Map<string,number>();
 for(const movement of store.movements){
  if(!movement.debtId||movement.voided||(!movement.customerAdvance&&!['opening','sale','purchase'].includes(movement.kind)))continue;
  const stamp=Date.parse(movement.at),previous=origins.get(movement.debtId);
  if(Number.isFinite(stamp)&&(previous===undefined||stamp<previous))origins.set(movement.debtId,stamp);
 }
 const date=(debt:Debt)=>origins.get(debt.id)??Date.parse(debt.due);
 return store.debts.filter(debt=>debtAccountId(debt)===accountId&&debt.total>debt.paid)
  .sort((a,b)=>date(a)-date(b)||a.due.localeCompare(b.due)||(a.id<b.id?-1:a.id>b.id?1:0));
}

export function customerForAdvance(store:Store,accountId:string):Contact|undefined{
 const prefix='receivable:contact:';
 if(!accountId.startsWith(prefix))return undefined;
 const id=accountId.slice(prefix.length);
 return store.contacts.find(contact=>contact.id===id&&!contact.archived);
}

export function branchDebtBalance(debts:Debt[],peer:string){
 return debts.reduce((sum,debt)=>debt.side==='payable'&&debt.branchPeerId===peer?sum+Math.max(0,debt.total-debt.paid):sum,0);
}

export function findDebtAccount(store:Store,id:string):DebtAccount|undefined{
 const [side,type,...key]=id.split(':');
 if(type==='contact'&&(side==='receivable'||side==='payable'))return contactAccount(store,key.join(':'),side);
 return debtAccounts(store).find(account=>account.id===id);
}
