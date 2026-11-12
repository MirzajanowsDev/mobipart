import type {Product} from './domain';
import {receiptEscape,receiptMoney} from './receipt.ts';

export function selectCatalogProducts(products:Product[],selectedIds?:ReadonlySet<string>):Product[]{
 return products.filter(p=>!p.archived&&(!selectedIds||selectedIds.has(p.id)));
}

/** Only customer-facing fields and embedded images are included in the exported file. */
export function catalogHTML(storeName:string,products:Product[],showPrices:boolean,photos:ReadonlyMap<string,string>=new Map()):string{
 const e=receiptEscape;
 return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Каталог товаров</title><style>
 @page{size:A4 portrait;margin:14mm}*{box-sizing:border-box}body{margin:0;font-family:Arial,'DejaVu Sans',sans-serif;font-size:10pt;line-height:1.35;color:#20263d}
 h1{font-size:20pt;margin:0 0 5px}.store{color:#5665d8;font-size:12pt;font-weight:bold}.meta{color:#68718a;margin:5px 0 16px}
 table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}th{text-align:left;background:#eef0ff;font-size:9pt}th,td{border:1px solid #dce1ef;padding:5px;vertical-align:middle;overflow-wrap:anywhere}tr{break-inside:avoid;page-break-inside:avoid}
 .photo{width:22mm;height:22mm;object-fit:contain;display:block;margin:auto}.no-photo{text-align:center;color:#68718a;font-size:8pt}.detail{color:#68718a;font-size:9pt;margin-top:3px}.price{text-align:right;font-weight:bold;font-variant-numeric:tabular-nums}
 </style></head><body><div class="store">${e(storeName)}</div><h1>Каталог товаров</h1><div class="meta">Товаров: ${products.length}${showPrices?' · Цены в сомах':''}</div>
 <table class="product-catalog"><colgroup><col style="width:26mm"><col${showPrices?'':' style="width:auto"'}>${showPrices?'<col style="width:36mm">':''}</colgroup><thead><tr><th>Фото</th><th>Товар</th>${showPrices?'<th class="price">Цена, сом</th>':''}</tr></thead><tbody>${products.map(p=>{
  const photo=photos.get(p.id),safePhoto=photo&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo);
  return `<tr><td>${safePhoto?`<img class="photo" src="${photo}" alt="${e(p.name)}">`:'<div class="no-photo">Нет фото</div>'}</td><td><b>${e(p.name)}</b><div class="detail">${e(p.category)}${p.article?` · Артикул: ${e(p.article)}`:''}${p.code?` · Код: ${e(p.code)}`:''} · ${e(p.unit||'шт.')}</div></td>${showPrices?`<td class="price">${receiptMoney(p.price)}</td>`:''}</tr>`;
 }).join('')}</tbody></table></body></html>`;
}
