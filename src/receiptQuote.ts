import {money,type Command,type Product} from './domain.ts';
import {parseImportPrice,productImportMatches,type ImportRow} from './productImport.ts';
export type ReceiptItem={product:Product;qty:number;isNew:boolean};

export function prepareReceiptImport(rows:ImportRow[],products:Product[],items:ReceiptItem[],newId:()=>string){
 if(rows.length+items.length>100)throw Error('В одной накладной не больше 100 товаров.');
 const match=productImportMatches(products);
 const ids=new Set(items.map(item=>item.product.id));
 const newKeys=new Set(items.filter(item=>item.isNew).map(({product})=>receiptProductKey(product)));
 return rows.map(row=>{
  const invalid=(message:string)=>Error('Строка '+row.row+'. '+message);
  const quantity=row.quantity.replace(/\s/g,'');
  const qty=Number(quantity);
  if(!/^\d+$/.test(quantity)||qty<1||qty>1_000_000)throw invalid('Укажите целое количество от 1 до 1 000 000.');
  let found:ReturnType<typeof match>;
  try{found=match(row,true);}
  catch(error){throw invalid(error instanceof Error?error.message:String(error));}
  const product=found&&(found.by==='article'||!row.article||!found.product.article)?found.product:undefined;
  if(product?.archived)throw invalid('Товар находится в корзине каталога.');
  let draftCost:string|undefined;
  if(String(row.cost).trim()){
   try{
    const original=String(row.cost).trim();
    const minor=parseImportPrice(row.cost);
    draftCost=/^\d+(?:[.,]\d{1,2})?$/.test(original)?original:String(minor/100);
   }catch{throw invalid('Проверьте закупочную цену.');}
  }
  if(product){
   if(ids.has(product.id))throw invalid('Товар «'+product.name+'» уже есть в накладной.');
   ids.add(product.id);
   return {product,qty,isNew:false,draftCost};
  }
  if(!row.name||row.name.length>120||row.article.length>100||row.category.length>100)throw invalid('Проверьте название, артикул и категорию нового товара.');
  if(!row.article&&products.some(item=>!item.archived&&receiptName(item.name)===receiptName(row.name))){
   throw invalid('Есть несколько товаров с таким названием. Укажите артикул.');
  }
  const key=receiptProductKey(row);
  if(newKeys.has(key))throw invalid('Эта позиция уже есть в накладной.');
  newKeys.add(key);
  let price:number,dealerPrice:number;
  try{price=parseImportPrice(row.price);dealerPrice=parseImportPrice(row.dealerPrice);}
  catch{throw invalid('Проверьте оптовую и дилерскую цены нового товара.');}
  const created:Product={id:newId(),name:row.name,article:row.article,category:row.category||'Прочее',code:'',stock:qty,unit:'шт.',minimum:3,cost:0,price,dealerPrice};
  return {product:created,qty,isNew:true,draftCost};
 });
}

const receiptName=(name:string)=>name.trim().toLocaleLowerCase().replace(/\s+/g,' ');
function receiptProductKey(product:{name:string;article?:string}){
 return product.article?'article:'+receiptName(product.article):'name:'+receiptName(product.name);
}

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
