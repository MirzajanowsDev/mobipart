import {validDollarRate,type Currency,type DocumentCurrency} from './currency.ts';
import {loginLabel} from './login.ts';
import {defaultReceiptPhone,saleReturnLines,lineTotal} from './domain.ts';
import type {Store,DocumentLine,Movement} from './domain';

export const receiptAdministrator='Mobipart';
export const saleDocumentTitle=(_number:string)=>'Товарный чек';
export const hasSaleDocument=(sale:Movement)=>sale.kind==='sale'&&!sale.voided&&sale.documentEnabled!==false;

export type Receipt={rateAtOperation?:number;currencyNotice?:string;documentCurrency?:DocumentCurrency;stockDocument?:{title:string;party:string;showAmounts:boolean;source?:string;refund?:number;debtReduction?:number};returnedAmount?:number;refundedAmount?:number;returnedLines?:DocumentLine[];number:string;at:string;asOf:string;storeName:string;address:string;instagram:string;phone?:string;sellerEmail?:string;sellerLogin?:string;customerName:string;customerPhone?:string;customerDebt?:number;lines:DocumentLine[];subtotal:number;discount:number;discountPercent:number;total:number;paid:number;initialPaid:number;subsequentPaid:number;paymentMethod:'cash'|'transfer';cashPaid:number;transferPaid:number;remaining:number;due:string;dueTime?:string;status:string};
export function stockReceipt(store:Store,m:Movement):Receipt{
 const returning=m.kind==='return',supplier=m.stockDocument==='supplierReceipt';
 const lines=m.lines||[],subtotal=lines.reduce((total,line)=>total+lineTotal(line),0);
 const sale=returning?store.movements.find(item=>item.id===m.saleId):undefined;
 const supplierDebt=supplier?store.debts.find(debt=>debt.id===m.debtId):undefined;
 return {rateAtOperation:returning?(sale?.rateAtOperation??(sale?.documentCurrency?.currency==='USD'?sale.documentCurrency.dollarRate:undefined)):m.rateAtOperation,documentCurrency:returning?sale?.documentCurrency:m.documentCurrency,number:m.documentNumber||(returning?'ВЗ-':'ФП-')+m.id.replace(/-/g,'').slice(0,12).toUpperCase(),
  at:m.at,asOf:m.at,storeName:store.name,address:store.receiptDetails?.address||'',instagram:store.receiptDetails?.instagram||'',
  phone:store.receiptDetails?.phone??defaultReceiptPhone,lines,subtotal,total:returning?-m.revenue:subtotal,
  discount:0,discountPercent:0,customerName:m.customerName||'',paid:supplier?Math.max(0,-m.cash):0,initialPaid:supplier?Math.max(0,-m.cash):0,subsequentPaid:0,cashPaid:0,transferPaid:0,
  remaining:supplier?m.amount??0:0,due:supplierDebt?.due||'',paymentMethod:m.paymentMethod||'cash',status:'',
  stockDocument:{title:returning?'Документ возврата':supplier?'Номенклатурная накладная':'Межфилиальная передача',
   party:returning?'Клиент: '+(m.customerName||'не указан'):supplier?'Поставщик: '+(m.customerName||'не указан'):m.title,
   showAmounts:returning||supplier,source:sale?.documentNumber,refund:returning?-m.cash:undefined,debtReduction:returning?m.debtReduction||0:undefined}};
}
export function saleReceipt(s:Store,saleId:string,asOf=new Date().toISOString()):Receipt{
 const sales=s.movements.filter(m=>m.kind==='sale'),index=sales.findIndex(m=>m.id===saleId),sale=sales[index];
 if(sale?.voided)throw Error('Документ аннулирован.');
 if(sale?.documentEnabled===false)throw Error('Продажа оформлена без документа A4.');
 if(!sale||!sale.lines?.length)throw Error('У этой операции нет сохранённых строк продажи для документа.');
 const subtotal=sale.lines.reduce((sum,l)=>sum+l.qty*l.price,0),discount=sale.discount||0,discountPercent=sale.discountPercent||0,originalTotal=subtotal-discount;
 if(originalTotal!==sale.revenue)throw Error('Сумма строк с учётом скидки не совпадает с продажей. Проверьте данные документа.');
 const debt=s.debts.find(d=>d.id===(sale.debtId||sale.id+'-debt'));
 if(sale.cash<originalTotal&&!debt)throw Error('Не найдена задолженность этой продажи. Проверьте данные.');
 const payments=s.movements.filter(m=>m.kind==='payment'&&!m.voided&&m.debtId===debt?.id);
 const returns=s.movements.filter(m=>m.kind==='return'&&!m.voided&&m.saleId===sale.id);
 const returnedAmount=returns.reduce((sum,m)=>sum-m.revenue,0),refundedAmount=returns.reduce((sum,m)=>sum-m.cash,0),total=originalTotal-returnedAmount;
 const returnedLines=returns.flatMap(m=>m.lines||[]);
 const cashPaid=(sale.paymentMethod!=='transfer'?sale.cash:0)+payments.filter(m=>m.paymentMethod!=='transfer').reduce((sum,m)=>sum+m.cash,0)+returns.filter(m=>m.paymentMethod!=='transfer').reduce((sum,m)=>sum+m.cash,0);
 const transferPaid=(sale.paymentMethod==='transfer'?sale.cash:0)+payments.filter(m=>m.paymentMethod==='transfer').reduce((sum,m)=>sum+m.cash,0)+returns.filter(m=>m.paymentMethod==='transfer').reduce((sum,m)=>sum+m.cash,0);
 const subsequentPaid=debt?.paid||0,paid=sale.cash+subsequentPaid-refundedAmount,remaining=total-paid;
 const contactId=debt?.contactId||sale.contactId;
 const customerDebt=contactId?s.debts.filter(d=>d.contactId===contactId&&d.side==='receivable').reduce((sum,d)=>sum+d.total-d.paid,0):undefined;
 if(remaining<0)throw Error('Оплаты превышают сумму документа.');
 return {rateAtOperation:sale.rateAtOperation,documentCurrency:sale.documentCurrency,returnedAmount,refundedAmount,returnedLines,number:sale.documentNumber||'ПР-'+String(index+1).padStart(6,'0'),at:sale.at,asOf,storeName:s.name,address:s.receiptDetails?.address||'',instagram:s.receiptDetails?.instagram||'',phone:s.receiptDetails?.phone??defaultReceiptPhone,sellerEmail:sale.sellerEmail,sellerLogin:sale.sellerLogin||(sale.sellerEmail?loginLabel(sale.sellerEmail):undefined),
  customerName:sale.customerName||s.contacts.find(c=>c.id===contactId)?.name||'',customerPhone:sale.customerPhone??s.contacts.find(c=>c.id===contactId)?.phone,customerDebt,
  lines:sale.lines.map(l=>({...l,unit:l.unit||'шт.'})),subtotal,discount,discountPercent,total,paid,initialPaid:sale.cash,subsequentPaid,paymentMethod:sale.paymentMethod||'cash',cashPaid,transferPaid,remaining,due:debt?.due||'',dueTime:debt?.dueTime,
  status:returns.length&&!saleReturnLines(s,sale).length?'Полностью возвращено':returns.length?'Частичный возврат':remaining===0?'Оплачено':paid===0?'В долг':'Частично оплачено'};
}
export const receiptEscape=(v:unknown)=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const receiptMoney=(n:number)=>(n/100).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
export function documentMoney(currency?:DocumentCurrency){
 const rate=currency?.currency==='USD'&&validDollarRate(currency.dollarRate)?currency.dollarRate:undefined;
 const unit=rate?'USD':'сом';
 const amount=(n:number)=>rate?receiptMoney(n*100/rate):receiptMoney(n);
 return {unit,amount,format:(n:number)=>amount(n)+' '+unit};
}
/** Display currency may change, but conversion always uses the rate captured at the operation. */
export function receiptInCurrency(receipt:Receipt,currency:Currency):Receipt{
 if(currency==='KGS')return {...receipt,documentCurrency:{currency:'KGS'},currencyNotice:undefined};
 const rate=receipt.rateAtOperation??(receipt.documentCurrency?.currency==='USD'?receipt.documentCurrency.dollarRate:undefined);
 if(rate===undefined||!validDollarRate(rate))return {...receipt,documentCurrency:{currency:'KGS'},currencyNotice:'Исторический курс не сохранён. Суммы показаны в сомах.'};
 return {...receipt,documentCurrency:{currency:'USD',dollarRate:rate},currencyNotice:undefined};
}
export const receiptDate=(iso:string)=>new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Bishkek',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(iso));

export function saleReceiptDisplay(r:Receipt){
 const returned=new Map<string,number>();
 for(const line of r.returnedLines||[])returned.set(line.productId,(returned.get(line.productId)||0)+line.qty);
 const lines=r.lines.map(line=>({...line,qty:line.qty-(returned.get(line.productId)||0)})).filter(line=>line.qty>0);
 const subtotal=lines.reduce((sum,line)=>sum+line.qty*line.price,0);
 const status=returned.size&&r.total===0?'Закрыто':r.remaining===0?'':r.paid===0?'В долг':'Частичная оплата';
 return {lines,subtotal,discount:subtotal-r.total,status};
}

function stockReceiptHTML(r:Receipt,width?:58|80){
 const document=r.stockDocument!,e=receiptEscape,{amount:m,unit}=documentMoney(r.documentCurrency);
 const contacts=`${r.address?`<div>Адрес: ${e(r.address)}</div>`:''}${r.phone?`<div>Телефон: ${e(r.phone)}</div>`:''}${r.instagram?`<div>Instagram: ${e(r.instagram)}</div>`:''}`;
 return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${e(r.number)}</title><style>
 @page{${width?'margin:2mm':'size:A4 portrait;margin:16mm 10mm'}}body{margin:0;font: ${width?(width===58?'8':'9'):'11'}pt Arial,sans-serif;color:#111;${width?`max-width:${width-5}mm;overflow-wrap:anywhere`:''}}.ticket{display:flex;justify-content:space-between;gap:2mm}.ticket time{text-align:right}footer{margin-top:3mm}table{width:100%;border-collapse:collapse}th,td{border:1px solid #888;padding:4px;text-align:left;overflow-wrap:anywhere}tr{break-inside:avoid}.num{text-align:right}.stock-total{text-align:right}
 ${width?'h2{font-size:1.25em}.ticket>*{min-width:0}table{table-layout:fixed}th,td{padding:2px}th:first-child{width:50%}':'table{table-layout:fixed}'}
 </style></head><body><strong>${e(r.storeName)}</strong><h2>${e(document.title)}</h2>
 <p class="ticket"><strong>№ ${e(r.number)}</strong><time>${e(receiptDate(r.at))}</time></p><p>${e(document.party)}</p>${r.currencyNotice?`<p>${e(r.currencyNotice)}</p>`:''}
 ${width?'':contacts}${document.source?`<p>Продажа: ${e(document.source)}</p>`:''}
 <table>${!width?(document.showAmounts?'<colgroup><col style="width:52%"><col style="width:14%"><col style="width:17%"><col style="width:17%"></colgroup>':'<colgroup><col style="width:75%"><col style="width:25%"></colgroup>'):''}<thead><tr><th>Товар</th><th>Количество</th>${document.showAmounts&&!width?`<th class="num">Цена за шт., ${unit}</th>`:''}${document.showAmounts?`<th class="num">Сумма, ${unit}</th>`:''}</tr></thead><tbody>
 ${r.lines.map(line=>`<tr><td>${e(line.name)}</td><td>${e(line.qty)} ${e(line.unit||'шт.')}</td>${document.showAmounts&&!width?`<td class="num">${m(line.price)}</td>`:''}${document.showAmounts?`<td class="num">${m(lineTotal(line))}</td>`:''}</tr>`).join('')}</tbody></table>
 ${document.refund!==undefined&&r.subtotal>r.total?`<p>Скидка исходной продажи: ${m(r.subtotal-r.total)} ${unit}</p>`:''}
 ${document.showAmounts?`<p class="stock-total"><strong>Итого: ${m(r.total)} ${unit}</strong></p>`:''}
 ${r.remaining&&document.refund===undefined?`<p>Оплачено при приёмке: ${m(r.initialPaid)} ${unit}</p><p>В долг по накладной: ${m(r.remaining)} ${unit}${r.due?` · срок оплаты: ${e(r.due)}`:''}</p>`:''}
 ${document.refund!==undefined?`<p>Возвращено денег: ${m(document.refund)} ${unit} · долг уменьшен на ${m(document.debtReduction||0)} ${unit}</p>`:''}
 ${width?`<footer>${contacts}</footer>`:''}</body></html>`;
}

/** No external resources or scripts. Text is escaped, prices and units are sale snapshots. */
export function receiptHTML(r:Receipt,{showDiscount=true}:{showDiscount?:boolean}={}):string{
 if(r.stockDocument)return stockReceiptHTML(r);
 const e=receiptEscape,buyer=[r.customerName,r.customerPhone].filter(Boolean).join(' · '),{amount:m,unit}=documentMoney(r.documentCurrency),d=saleReceiptDisplay(r),withDiscount=showDiscount||r.lines.some(l=>l.discount!==undefined);
 return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(r.number)}</title><style>
 @page{size:A4 portrait;margin:16mm 10mm}*{box-sizing:border-box}body{-webkit-print-color-adjust:exact;print-color-adjust:exact;margin:0;width:100%;font-family:Arial,'DejaVu Sans',sans-serif;font-size:9pt;line-height:1.3;color:#20263d;background:white}
 .top{display:flex;gap:5mm;align-items:flex-start;justify-content:space-between;border-bottom:1.5px solid #5665d8;padding-bottom:10.5px;margin-bottom:13.5px}.heading{flex:1;min-width:0}.brand{font-size:9pt;color:#5665d8;font-weight:bold;letter-spacing:.75px}h1{font-size:16.5pt;margin:5.25px 0 3px;font-weight:700}.meta{color:#59627b;font-size:8.5pt}.badge{display:inline-block;border:.75px solid #5665d8;padding:3px 9px;margin-top:7.5px;border-radius:3px;font-weight:bold;color:#303b82}.buyer{margin:0 0 13.5px;overflow-wrap:anywhere}
 table{border-collapse:collapse;width:100%;table-layout:fixed}thead{display:table-header-group}th{background:#eef0ff;color:#303b82;font-size:8.5pt;text-align:left;font-weight:bold}th,td{padding:3px 4px;border:1.5pt solid #111111;vertical-align:top;overflow-wrap:anywhere;word-wrap:break-word}tbody tr{break-inside:avoid;page-break-inside:avoid}.num{text-align:right;font-variant-numeric:tabular-nums}.center{text-align:center}.item-name{word-break:break-word}
 .summary{margin:15px 0 0 auto;width:64%;break-inside:avoid;page-break-inside:avoid}.summary td{border:0;padding:3px 0}.summary .total td{border-top:1.5px solid #5665d8;font-size:9.75pt;font-weight:bold;padding-top:5px}.summary .balance td{font-weight:bold;color:#303b82}.notes{width:46%;font-size:7.5pt;line-height:1.4;color:#59627b;overflow-wrap:anywhere;break-inside:avoid;page-break-inside:avoid}
 </style></head><body><div class="top"><div class="heading"><div class="brand">${e(r.storeName)}</div><h1>${saleDocumentTitle(r.number)}</h1><div class="meta">№ ${e(r.number)} · ${e(receiptDate(r.at))}</div>${d.status?`<div class="badge">${e(d.status)}</div>`:''}</div><div class="notes">Оплаты учтены на ${e(receiptDate(r.asOf))}.<br>${r.address?`Адрес: ${e(r.address)}<br>`:''}${r.phone?`Телефон: <b>${e(r.phone)}</b><br>`:""}${r.instagram?`Instagram: <b>${e(r.instagram)}</b><br>`:''}Спасибо за покупку!</div></div>
 ${r.currencyNotice?`<div class="buyer">${e(r.currencyNotice)}</div>`:''}<div class="buyer">Администратор: ${e(receiptAdministrator)}<br>Покупатель: ${buyer?e(buyer):'не указан'}<br>Наличные: ${m(r.cashPaid)} ${unit} · Перевод: ${m(r.transferPaid)} ${unit}</div>
 <table aria-label="Товары"><colgroup><col style="width:6%"><col style="width:40%"><col style="width:10%"><col style="width:10%"><col style="width:16%"><col style="width:18%"></colgroup><thead><tr><th class="center">№</th><th>Название</th><th class="num">Кол-во</th><th class="center">Ед. изм.</th><th class="num">Цена, ${unit}</th><th class="num">Сумма, ${unit}</th></tr></thead><tbody>${d.lines.map((l,i)=>`<tr><td class="center">${i+1}</td><td class="item-name">${e(l.name)}</td><td class="num">${e(l.qty)}</td><td class="center">${e(l.unit||'шт.')}</td><td class="num">${m(l.price)}</td><td class="num">${m(l.qty*l.price)}</td></tr>`).join('')}</tbody></table>
 <table class="summary"><tbody>
 ${withDiscount?`<tr><td>Сумма товаров</td><td class="num">${m(d.subtotal)} ${unit}</td></tr>${d.discount?`<tr><td>Скидка${r.discountPercent&&!r.returnedLines?.length?` (${(r.discountPercent/100).toLocaleString('ru-RU')}%)`:''}</td><td class="num">−${m(d.discount)} ${unit}</td></tr>`:''}`:''}
 <tr class="total"><td>Итого</td><td class="num">${m(r.total)} ${unit}</td></tr>
 ${!r.refundedAmount?`<tr><td>Получено при продаже</td><td class="num">${m(r.initialPaid)} ${unit}</td></tr>${r.subsequentPaid?`<tr><td>Погашено позже</td><td class="num">${m(r.subsequentPaid)} ${unit}</td></tr>`:''}`:''}
 <tr><td>Всего получено</td><td class="num">${m(r.paid)} ${unit}</td></tr><tr class="balance"><td>Долг по этому документу</td><td class="num">${m(r.remaining)} ${unit}</td></tr>${r.customerDebt!==undefined?`<tr class="balance"><td>Общий долг контакта</td><td class="num">${m(r.customerDebt)} ${unit}</td></tr>`:''}${r.remaining&&r.due?`<tr><td>Оплатить до</td><td class="num">${e(r.due.split('-').reverse().join('.'))}${r.dueTime?` в ${e(r.dueTime)}`:''}</td></tr>`:''}</tbody></table>
 </body></html>`;
}

/** Compact, escaped receipt for thermal printers. The printer dialog controls paper feed. */
export function thermalReceiptHTML(r:Receipt,width:58|80,{showDiscount=true}:{showDiscount?:boolean}={}):string{
 if(r.stockDocument)return stockReceiptHTML(r,width);
 const e=receiptEscape,buyer=[r.customerName,r.customerPhone].filter(Boolean).join(' · '),{amount:m,unit}=documentMoney(r.documentCurrency),d=saleReceiptDisplay(r),currency=width===80?(unit==='USD'?' USD':''):' '+unit;
 const row=(label:string,value:string)=>`<div class="row"><span>${e(label)}</span><strong>${value}</strong></div>`;
 return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(r.number)}</title><style>
 @page{margin:0}*{box-sizing:border-box}body{margin:0;padding:3mm;width:${width}mm;max-width:100%;font:${width===58?'7.5':'8'}pt/1.08 Arial,'DejaVu Sans',sans-serif;color:#000;background:#fff;overflow-wrap:anywhere}.center{text-align:center}.brand{font-size:1.2em;font-weight:bold}.heading{line-height:1.15;text-transform:uppercase}.ticket{display:flex;justify-content:space-between;gap:2mm;align-items:start;margin-top:1.5mm}.ticket strong{min-width:0}.ticket time{text-align:right;flex-shrink:0}.buyer{margin-top:0.5mm}.sep{border-top:1px dashed #000;margin:1mm 0}.double{border-top:3px double #000}.row{display:flex;justify-content:space-between;gap:1.5mm}.row>*{min-width:0}.row strong{text-align:right;flex-shrink:0;max-width:60%}.item{margin-bottom:0.2mm;break-inside:avoid}.item-name{overflow-wrap:anywhere}.item-detail{text-align:right;font-variant-numeric:tabular-nums}.total{font-size:1.08em}.foot{font-size:${width===58?'7.5':'8.5'}pt;line-height:1.15;margin-top:1mm}
 </style></head><body><div class="sep double"></div><div class="center heading"><div class="brand">${e(r.storeName)}</div><div>Добро пожаловать!</div><div>${saleDocumentTitle(r.number)}</div></div>
 ${r.currencyNotice?`<div class="center">${e(r.currencyNotice)}</div>`:''}<div class="ticket"><strong>№ ${e(r.number)}</strong><time>${e(receiptDate(r.at))}</time></div>
 ${buyer?`<div class="buyer">Покупатель: ${e(buyer)}</div>`:''}<div class="sep"></div>
 ${d.lines.map(l=>`<div class="item"><div class="item-name">${e(l.name)}</div><div class="item-detail">${e(l.qty)} ${e(l.unit||'шт.')} × ${m(l.price)} = ${m(l.qty*l.price)}${currency}</div></div>`).join('')}
 <div class="sep"></div>${showDiscount&&d.discount?row('Скидка','−'+m(d.discount)+currency):''}<div class="total">${row('Итого',m(r.total)+currency)}</div>
 ${r.remaining?`${row('Остаток долга',m(r.remaining)+currency)}${r.due?`<div>Оплатить до: ${e(r.due)}${r.dueTime?' '+e(r.dueTime):''}</div>`:''}`:''}
 <div class="sep"></div><div class="center foot">
 ${r.phone?`<div>Тел.: ${e(r.phone)}</div>`:''}${r.address?`<div>Адрес: ${e(r.address)}</div>`:''}${r.instagram?`<div>Instagram: ${e(r.instagram)}</div>`:''}
 <div>Спасибо за покупку!</div></div><div class="sep double"></div></body></html>`;
}
