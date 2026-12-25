import {apply,day,sample,type Command,type Store} from './domain';

export const demoMode=process.env.EXPO_PUBLIC_MOBIPART_DEMO==='1';
export const demoId='mobipart-demo';
const demoKey='mobipart-demo-crm-v1';
let snapshot:Store|undefined;
let updatedAt=new Date().toISOString();

export function demoContext(){
 if(!snapshot){
  try{const saved=sessionStorage.getItem(demoKey);if(saved)snapshot=JSON.parse(saved) as Store;}catch{}
  if(!snapshot){
   snapshot={...sample(),name:'Mobipart · Демо',dollarRate:8900,suppliers:[{id:'demo-supplier',name:'Демо-поставщик',phone:''}],
    receiptDetails:{address:'Демо-магазин',instagram:'',phone:''}};
  }
 }
 return {orgId:demoId,role:'admin' as const,payload:snapshot,updatedAt};
}

export function demoExecute(command:Command,id:string):Store{
 let next=demoContext().payload;
 if(next.processed.includes(id))return next;
 const at=new Date().toISOString();
 switch(command.type){
 case 'supplierAdd':
  next={...next,suppliers:[...(next.suppliers??[]),{id,name:command.name,phone:command.phone}]};
  break;
 case 'supplierUpdate':
 case 'supplierArchive':
  next={...next,suppliers:(next.suppliers??[]).map(supplier=>supplier.id!==command.supplierId?supplier:
   command.type==='supplierArchive'?{...supplier,archived:true}:{...supplier,name:command.name,phone:command.phone})};
  break;
 case 'supplierReceipt': {
  const supplier=next.suppliers?.find(item=>item.id===command.supplierId&&!item.archived);
  if(!supplier)throw Error('Поставщик не найден.');
  const lines=command.lines.map(({productId,product,qty,cost},index)=>{
   if(product&&!next.products.some(item=>item.id===product.id)){
    next=apply(next,{type:'product',product:{...product,stock:0}},id+'-product-'+index,at);
   }
   const item=next.products.find(p=>p.id===productId);
   if(!item)throw Error('Товар не найден.');
   next=apply(next,{type:'purchase',productId,qty,cost,paid:qty*cost,contactId:'',due:day()},id+'-line-'+index,at);
   return {productId,name:item.name,qty,cost,price:cost,unit:item.unit};
  });
  const total=lines.reduce((sum,line)=>sum+line.cost*line.qty,0),paid=command.paid??total;
  next={...next,movements:[{id,kind:'purchase',at,title:'Приёмка · '+supplier.name,stockDocument:'supplierReceipt',
   customerName:supplier.name,category:'Приёмка',amount:total,cash:-paid,revenue:0,cogs:0,expense:0,lines},
   ...next.movements.filter(movement=>!movement.id.startsWith(id+'-line-'))]};
  break;
 }
 default:
  if(command.type.startsWith('branch'))throw Error('Межфилиальные операции доступны в рабочей CRM.');
  next=apply(next,command,id,at);
  if(next===snapshot||!next.processed.includes(id))throw Error('Эта операция доступна в рабочей CRM.');
 }
 snapshot=next.processed.includes(id)?next:{...next,processed:[...next.processed,id]};
 updatedAt=at;
 try{sessionStorage.setItem(demoKey,JSON.stringify(snapshot));}catch{}
 return snapshot;
}

export function resetDemo(){
 snapshot=undefined;
 try{sessionStorage.removeItem(demoKey);}catch{}
}
