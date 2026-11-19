import {money,type Product} from './domain.ts';
import type {CatalogCategory} from './catalogView';
export type ImportRow={row:number;category:string;name:string;article:string;quantity:string;price:string;cost:string;dealerPrice:string};
const norm=(s:string)=>s.trim().toLocaleLowerCase();
const header=(s:string)=>norm(s).replace(/ё/g,'е').replace(/[^\p{L}\p{N}]/gu,'');
export async function parseProductFile(name:string,buffer:ArrayBuffer):Promise<ImportRow[]>{
 const ext=name.toLowerCase().split('.').pop();
 if(!['xlsx','xls','csv'].includes(ext||''))throw Error('Выберите файл XLSX, XLS или CSV.');
 const {read,utils}=await import('xlsx');
 const book=ext==='csv'?read(new TextDecoder().decode(buffer),{type:'string',raw:true,sheetRows:2002}):read(buffer,{type:'array',sheetRows:2002});
 const sheet=book.Sheets[book.SheetNames[0]];if(!sheet)throw Error('Таблица пуста.');
 const data=utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:false,defval:'',blankrows:true});
 if(!data.length)throw Error('Таблица пуста.');
 const columns=data[0].map(v=>header(String(v))),find=(names:string[])=>columns.findIndex(c=>names.includes(c));
 const category=find(['категория','category']), product=find(['название','названиетовара','товар','наименование','наименованиетовара','name']), article=find(['артикул','артикуль','article','sku']), quantity=find(['количество','колво','количествошт','штколво','шт','остаток','quantity']);
 const wholesale=find(['оптоваяцена','ценаоптом','оптом','оптовая','wholesaleprice']);
 const price=wholesale>=0?wholesale:find(['продажнаяцена','ценапродажи','розничнаяцена','розница','продажная','price']);
 const cost=find(['закупочнаяцена','закупочная','закупка','себестоимость','cost']);
 const dealerPrice=find(['дилерскаяцена','дилерскиецены','ценадилера','дилерская','dealerprice']);
 if(product<0)throw Error('Добавьте столбец «Название».');
 return data.slice(1).map((r,i)=>({row:i+2,category:String(r[category]??'').trim(),name:String(r[product]??'').trim(),article:String(r[article]??'').trim(),quantity:String(r[quantity]??'').trim(),price:String(r[price]??'').trim(),cost:String(r[cost]??'').trim(),dealerPrice:String(r[dealerPrice]??'').trim()})).filter(r=>r.category||r.name||r.article||r.quantity);
}
export function prepareProductImport(rows:ImportRow[],products:Product[],categories:CatalogCategory[]){
 if(rows.length>2000)throw Error('В одном файле может быть до 2 000 товаров.');
 const articles=new Set(products.map(p=>norm(p.article||'')).filter(Boolean)),accepted:Pick<Product,'name'|'article'|'category'|'stock'|'price'|'cost'|'dealerPrice'>[]=[], issues:{row:number;message:string}[]=[];
 const result=categories.map(c=>({...c,words:[...c.words]}));
 for(const r of rows){
  const category=r.category||'Прочее',qty=r.quantity.replace(/\s/g,'')||'0';
  if(!r.name||r.name.length>120||r.article.length>100||category.length>100||!/^\d+$/.test(qty)||Number(qty)>1000000){issues.push({row:r.row,message:'Проверьте название, категорию, артикул и целое количество (0–1 000 000).'});continue;}
  const parsePrice=(value:string)=>money(value.replace(/\s/g,'')||'0');
  let prices;
  try{prices={price:parsePrice(r.price),cost:parsePrice(r.cost),dealerPrice:parsePrice(r.dealerPrice)};}
  catch{issues.push({row:r.row,message:'Цены должны быть числами от 0 с максимум двумя знаками после запятой.'});continue;}
  if(r.article&&articles.has(norm(r.article))){issues.push({row:r.row,message:`Артикул «${r.article}» уже существует.`});continue;}
  if(r.article)articles.add(norm(r.article));
  let saved=result.find(c=>norm(c.name)===norm(category));
  if(!saved&&category!=='Прочее'){
   if(result.length>=100){issues.push({row:r.row,message:'Достигнут предел в 100 категорий.'});if(r.article)articles.delete(norm(r.article));continue;}
   let n=result.length,id='import-category-'+n;while(result.some(c=>c.id===id))id='import-category-'+(++n);
   saved={id,name:category,words:[category]};result.push(saved);
  }
  accepted.push({name:r.name,article:r.article,category:saved?.name||category,stock:Number(qty),...prices});
 }
 return {accepted,issues,categories:result};
}
