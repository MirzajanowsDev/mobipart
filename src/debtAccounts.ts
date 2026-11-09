import type {Contact,Debt,Movement,Store} from './domain';

export function saleCustomer(contacts:Contact[],contactId:string,customerName:string,remaining:number){
 const contact=contacts.find(c=>c.id===contactId&&!c.archived);
 if(contactId&&!contact)throw Error('Выбранный контакт не найден. Выберите клиента заново.');
 const name=contact?.name||customerName.trim();
 if(remaining>0&&!contactId&&!name)throw Error('Для продажи в долг выберите клиента из базы или укажите имя покупателя.');
 return {contactId:contact?.id||'',customerName:name};
}

export type DebtAccount={id:string;name:string;contactId:string;side:Debt['side'];debts:Debt[];total:number;paid:number;remaining:number};
export const debtAccountId=(d:Pick<Debt,'id'|'contactId'|'side'|'supplierId'>)=>d.side+':'+(d.supplierId?'supplier:'+d.supplierId:d.contactId?'contact:'+d.contactId:'debt:'+d.id);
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
 return store.movements.flatMap(m=>{
  const d=m.debtId?debts.get(m.debtId):undefined;
  const linked=m.debtId?store.debts.find(d=>d.id===m.debtId):undefined;
  const matchesContact=account.contactId&&(m.contactId||linked?.contactId)===account.contactId&&(m.side||linked?.side||'receivable')===account.side;
  return (d||matchesContact)&&['opening','sale','return','payment','purchase'].includes(m.kind)?[{movement:m,amount:m.kind==='return'?-m.revenue:m.kind==='payment'?Math.abs(m.cash):m.kind==='sale'?m.revenue:m.amount??d?.total??0,debt:d}]:[];
 }).sort((a,b)=>Date.parse(b.movement.at)-Date.parse(a.movement.at));
}
