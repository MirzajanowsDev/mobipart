import {money,type Product} from './domain.ts';
import type {CatalogCategory} from './catalogView';
type PriceCell=string|number;
export type ImportRow={row:number;category:string;name:string;article:string;quantity:string;price:PriceCell;cost:PriceCell;dealerPrice:PriceCell};
const norm=(s:string)=>s.trim().toLocaleLowerCase();
const header=(s:string)=>norm(s).replace(/ё/g,'е').replace(/[^\p{L}\p{N}]/gu,'');
export async function parseProductFile(name:string,buffer:ArrayBuffer):Promise<ImportRow[]>{
 const ext=name.toLowerCase().split('.').pop();
 if(!['xlsx','xls','csv'].includes(ext||''))throw Error('Выберите файл XLSX, XLS или CSV.');
 const {read,utils}=await import('xlsx');
 const book=ext==='csv'?read(new TextDecoder().decode(buffer),{type:'string',raw:true,sheetRows:2002}):read(buffer,{type:'array',cellDates:true,sheetRows:2002});
 const sheet=book.Sheets[book.SheetNames[0]];if(!sheet?.['!ref'])throw Error('В первом листе файла нет данных.');
 const firstRow=utils.decode_range(sheet['!ref']).s.r+1;
 const data=utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:false,defval:'',blankrows:true});
 if(!data.length)throw Error('В первом листе файла нет данных.');
 const columns=data[0].map(v=>header(String(v))),find=(names:string[])=>columns.findIndex(c=>names.includes(c));
 const category=find(['категория','category']), product=find(['название','названиетовара','товар','наименование','наименованиетовара','name']), article=find(['артикул','артикуль','article','sku']), quantity=find(['количество','колво','количествошт','штколво','шт','остаток','quantity']);
 const findPrice=(names:string[])=>columns.findIndex(c=>names.includes(c.replace(/(?:сом|kgs)$/u,'')));
 const wholesale=findPrice(['оптоваяцена','ценаоптом','оптом','оптовая','wholesaleprice']);
 const price=wholesale>=0?wholesale:findPrice(['продажнаяцена','ценапродажи','розничнаяцена','розница','продажная','цена','price']);
 const cost=findPrice(['закупочнаяцена','закупочная','закупка','себестоимость','cost']);
 const dealerPrice=findPrice(['дилерскаяцена','дилерскиецены','ценадилера','дилерская','dealerprice']);
 if(product<0)throw Error('В строке заголовков '+firstRow+' не найден столбец «Название» или «Наименование».');
 const rawRows=ext==='csv'?data:utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:'',blankrows:true});
 function priceCell(row:number,column:number,display:unknown){
  const raw=rawRows[row]?.[column];
  return typeof raw==='number'?raw:String(display??'').trim();
 }
 const rows=data.slice(1).map((r,i)=>({row:firstRow+i+1,category:String(r[category]??'').trim(),name:String(r[product]??'').trim(),article:String(r[article]??'').trim(),quantity:String(r[quantity]??'').trim(),price:priceCell(i+1,price,r[price]),cost:priceCell(i+1,cost,r[cost]),dealerPrice:priceCell(i+1,dealerPrice,r[dealerPrice])})).filter(r=>r.category||r.name||r.article||r.quantity||r.price!==''||r.cost!==''||r.dealerPrice!=='');
 if(!rows.length)throw Error('После строки заголовков нет строк с товарами.');
 return rows;
}
function importPrice(cell:PriceCell):number {
 if(typeof cell==='number'){
  const minor=cell*100;
  const tolerance=Number.EPSILON*Math.max(1,Math.abs(minor))*4;
  if(!Number.isFinite(cell)||cell<0||Math.abs(minor-Math.round(minor))>tolerance)throw Error('Неверная точность цены');
  return money(cell.toFixed(2));
 }
 let value=cell.trim();
 if(!value)return 0;
 value=value.replace(/\s*(?:сом\.?|KGS)$/iu,'');
 if(/^\d{1,3}(?:\s+\d{3})+(?:[.,]\d{1,2})?$/u.test(value))value=value.replace(/\s+/gu,'');
 else if(/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(value))value=value.replace(/\./g,'');
 else if(/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(value))value=value.replace(/,/g,'');
 return money(value);
}

function shownValue(value:PriceCell){
 const clean=String(value).replace(/[\r\n\t]+/g,' ');
 return '«'+(clean.length>60?clean.slice(0,60)+'…':clean)+'»';
}

export function prepareProductImport(rows:ImportRow[],categories:CatalogCategory[]){
 if(rows.length>2000)throw Error('В одном файле может быть до 2 000 товаров.');
 const accepted:Pick<Product,'name'|'article'|'category'|'stock'|'price'|'cost'|'dealerPrice'>[]=[], issues:{row:number;message:string}[]=[];
 const result=categories.map(c=>({...c,words:[...c.words]}));
 for(const r of rows){
  const category=r.category||'Прочее',qty=r.quantity.replace(/\s/g,'')||'0';
  const problems:string[]=[];
  if(!r.name)problems.push('Заполните столбец «Название».');
  else if(r.name.length>120)problems.push('«Название» содержит '+r.name.length+' символов, максимум 120.');
  if(r.article.length>100)problems.push('«Артикул» содержит '+r.article.length+' символов, максимум 100.');
  if(category.length>100)problems.push('«Категория» содержит '+category.length+' символов, максимум 100.');
  if(!/^\d+$/.test(qty)||Number(qty)>1000000){
   problems.push('«Количество»: '+shownValue(r.quantity)+'. Укажите целое число от 0 до 1 000 000.');
  }
  function readPrice(column:string,value:PriceCell){
   try{return importPrice(value);}
   catch{
    problems.push('«'+column+'»: '+shownValue(value)+'. Укажите сумму от 0 до 999 999 999,99 с максимум двумя знаками после запятой.');
    return 0;
   }
  }
  const prices={
   price:readPrice('Оптовая цена',r.price),
   cost:readPrice('Закупочная цена',r.cost),
   dealerPrice:readPrice('Дилерская цена',r.dealerPrice),
  };
  if(problems.length){
   issues.push({row:r.row,message:problems.join(' ')});
   continue;
  }
  let saved=result.find(c=>norm(c.name)===norm(category));
  if(!saved&&category!=='Прочее'){
   if(result.length>=100){issues.push({row:r.row,message:'Категория '+shownValue(category)+' отсутствует в каталоге, а лимит в 100 категорий уже достигнут.'});continue;}
   let n=result.length,id='import-category-'+n;while(result.some(c=>c.id===id))id='import-category-'+(++n);
   saved={id,name:category,words:[category]};result.push(saved);
  }
  accepted.push({name:r.name,article:r.article.trim(),category:saved?.name||category,stock:Number(qty),...prices});
 }
 return {accepted,issues,categories:result};
}
