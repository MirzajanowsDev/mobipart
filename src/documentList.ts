import {day,type Movement} from './domain.ts';
import {movementDocumentNumber} from './receipt.ts';

export const documentTabLabels={
 all:'Все',sale:'Продажи',receipt:'Приёмка',return:'Возвраты',transfer:'Передачи',trash:'Корзина документов',
} as const;
export type DocumentTab=keyof typeof documentTabLabels;
export type DocumentDateRange={since:string;until:string};

export function filterDocuments(movements:Movement[],{tab,query,range,admin}:{
 tab:DocumentTab;query:string;range:DocumentDateRange|null;admin:boolean;
}):Movement[]{
 const search=query.trim().toLowerCase();
 const trash=tab==='trash';
 if(trash&&!admin)return [];
 return movements.filter(m=>{
  if(m.voided||Boolean(m.documentHidden)!==trash)return false;
  const sale=m.kind==='sale'&&m.documentEnabled!==false;
  const refund=m.kind==='return';
  const receipt=m.stockDocument==='supplierReceipt';
  const transfer=m.stockDocument==='branchTransferSend'||m.stockDocument==='branchTransferAccept';
  if(!sale&&!refund&&!receipt&&!transfer)return false;
  if((receipt||transfer)&&!admin)return false;
  if((tab==='sale'&&!sale)||(tab==='receipt'&&!receipt)||
     (tab==='return'&&!refund)||(tab==='transfer'&&!transfer))return false;

  const date=range||(trash&&search)?day(new Date(m.at)):'';
  if(range&&(date<range.since||date>range.until))return false;
  if(!search)return true;
  const number=movementDocumentNumber(m);
  const searchable=trash?[number,date]:[number,m.customerName,m.title];
  return searchable.some(value=>value?.toLowerCase().includes(search));
 }).reverse();
}
