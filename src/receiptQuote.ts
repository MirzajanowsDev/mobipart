import {money,type Command,type Product} from './domain.ts';
export type ReceiptItem={product:Product;qty:number;isNew:boolean};
export function receiptQuote(items:ReceiptItem[],costs:Record<string,string>,partial:boolean,payment:string){
 const lines:Extract<Command,{type:'supplierReceipt'}>['lines']=items.map(({product,qty,isNew})=>{
  if(!Number.isSafeInteger(qty)||qty<1||qty>1_000_000)throw Error('Проверьте количество товара «'+product.name+'».');
  const cost=money(costs[product.id]??String(product.cost/100));
  return {productId:product.id,qty,cost,...(isNew?{product:{...product,stock:qty,cost}}:{})};
 });
 if(lines.length>100)throw Error('В одной накладной не больше 100 товаров.');
 const total=lines.reduce((sum,line)=>sum+line.qty*line.cost,0);
 if(!Number.isSafeInteger(total)||total>100_000_000_000)throw Error('Сумма накладной слишком большая.');
 const paid=partial?money(payment):total;if(paid>total)throw Error('Оплата больше суммы накладной.');
 return {lines,total,paid};
}
