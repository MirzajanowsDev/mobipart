import type {Product} from './domain';
import {orderProducts} from './catalogView.ts';
import {receiptEscape,receiptMoney} from './receipt.ts';

export type CatalogPhoto={data:string;width:number;height:number};
export type CatalogPrice='wholesale'|'dealer'|'none';
export type CatalogLayout={includePhotos:boolean;price:CatalogPrice};
export type CatalogExportOptions=CatalogLayout&{format:'pdf'|'xlsx'};

export const catalogPriceLabels={wholesale:'Оптовая цена',dealer:'Дилерская цена'} as const;

export function catalogPrice(product:Product,price:Exclude<CatalogPrice,'none'>):number{
 return price==='dealer'?(product.dealerPrice??0):product.price;
}

export function catalogPhoto(photos:ReadonlyMap<string,CatalogPhoto>,id:string):string|undefined{
 const photo=photos.get(id)?.data;
 return photo&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo)?photo:undefined;
}

export async function prepareCatalogPhotos(items:Product[],includePhotos:boolean,load:(uri:string)=>Promise<CatalogPhoto>,onProgress:(done:number,total:number)=>void){
 const photos=new Map<string,CatalogPhoto>();
 if(!includePhotos)return photos;
 for(const [index,product] of items.entries()){
  if(product.photoUri){
   try{photos.set(product.id,await load(product.photoUri));}
   catch{throw Error(`Не удалось подготовить фото товара «${product.name}». Проверьте подключение или выгрузите каталог без фото.`);}
  }
  onProgress(index+1,items.length);
 }
 return photos;
}

export function selectCatalogProducts(products:Product[],selectedIds?:ReadonlySet<string>):Product[]{
 return orderProducts(products.filter(p=>!p.archived&&(!selectedIds||selectedIds.has(p.id))),'alphabetical');
}

export function catalogHTML(storeName:string,products:Product[],{includePhotos,price}:CatalogLayout,photos:ReadonlyMap<string,CatalogPhoto>=new Map()):string{
 const e=receiptEscape;
 return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Каталог товаров</title><style>
 @page{size:A4 portrait;margin:14mm}*{box-sizing:border-box}body{margin:0;font-family:Arial,'DejaVu Sans',sans-serif;font-size:10pt;line-height:1.35;color:#20263d}
 h1{font-size:20pt;margin:0 0 10px}.store{color:#5665d8;font-size:12pt;font-weight:bold}
 table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}th{text-align:left;background:#eef0ff;font-size:9pt}th,td{border:1px solid #dce1ef;padding:5px;vertical-align:middle;overflow-wrap:anywhere}tr{break-inside:avoid;page-break-inside:avoid}
 .photo{width:22mm;height:22mm;object-fit:contain;display:block;margin:auto}.price{text-align:right;font-weight:bold;font-variant-numeric:tabular-nums}
 </style></head><body><div class="store">${e(storeName)}</div><h1>Каталог товаров</h1>
 <table class="product-catalog"><colgroup>${includePhotos?'<col style="width:26mm">':''}<col>${price!=='none'?'<col style="width:41mm">':''}</colgroup><thead><tr>${includePhotos?'<th class="catalog-photo">Фото</th>':''}<th class="catalog-name">Название</th>${price!=='none'?`<th class="price">${catalogPriceLabels[price]}, сом</th>`:''}</tr></thead><tbody>${products.map(product=>{
  const photo=includePhotos?catalogPhoto(photos,product.id):undefined;
  return `<tr>${includePhotos?`<td>${photo?`<img class="photo" src="${photo}" alt="">`:''}</td>`:''}<td class="catalog-name"><b>${e(product.name)}</b></td>${price!=='none'?`<td class="price">${receiptMoney(catalogPrice(product,price))}</td>`:''}</tr>`;
 }).join('')}</tbody></table></body></html>`;
}
