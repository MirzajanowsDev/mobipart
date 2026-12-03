import JsBarcode from 'jsbarcode';

export type LabelSize={width:number;height:number};
export const productLabelSize:LabelSize={width:40,height:20};
export type LabelProduct={name:string;article?:string;code:string;priceText:string};
const escape=(value:unknown)=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const dotsPerMM=203/25.4;
export function ean13(base:string):string{
 if(!/^\d{12}$/.test(base))throw Error('Для EAN-13 нужны 12 цифр без контрольной.');
 const sum=[...base].reduce((total,c,i)=>total+Number(c)*(i%2?3:1),0);
 return base+String((10-sum%10)%10);
}
export function generateProductCode(existing:Iterable<string>,entropy:()=>number):string{
 const used=new Set([...existing].map(code=>code.trim()));
 for(let i=0;i<50;i++){
  const value=entropy();if(!Number.isSafeInteger(value)||value<0)throw Error('Не удалось сгенерировать код.');
  const code=ean13('20'+String(value%10_000_000_000).padStart(10,'0'));
  if(!used.has(code))return code;
 }
 throw Error('Не удалось подобрать свободный код. Попробуйте ещё раз.');
}
export function labelSize(width:string,height:string):LabelSize{
 const w=Number(width.trim().replace(',','.')),h=Number(height.trim().replace(',','.'));
 if(!width.trim()||!height.trim()||!Number.isFinite(w)||!Number.isFinite(h)||w<20||w>82||h<15||h>200)throw Error('Укажите размер этикетки: ширина 20–82 мм, высота 15–200 мм.');
 return {width:w,height:h};
}
export function labelCopies(raw:string):number{
 if(!/^\d{1,3}$/.test(raw)||Number(raw)<1||Number(raw)>200)throw Error('Количество этикеток: от 1 до 200.');
 return Number(raw);
}
/** Vector bars have integer dot widths at the XP-365B's 203 dpi. */
export function productLabelSVG(product:LabelProduct,size:LabelSize):string{
 labelSize(String(size.width),String(size.height));
 const code=product.code.trim();if(!code)throw Error('Сначала укажите или сгенерируйте штрихкод.');
 if(!/^[\x20-\x7e]{1,80}$/.test(code))throw Error('Линейный штрихкод поддерживает цифры и латиницу. Для QR с другим текстом нужен отдельный формат.');
 const format=/^\d{13}$/.test(code)&&ean13(code.slice(0,12))===code?'EAN13':'CODE128';
 const encoded:{encodings?:{data:string}[]}={};
 try{JsBarcode(encoded,code,{format,displayValue:false,flat:true,margin:0});}catch{throw Error('Этот код нельзя напечатать линейным штрихкодом.');}
 const bits=(encoded.encodings||[]).map(e=>e.data).join('');
 if(!bits||!/^[01]+$/.test(bits))throw Error('Не удалось построить штрихкод.');
 const width=Math.round(size.width*dotsPerMM),height=Math.round(size.height*dotsPerMM),padding=Math.max(12,Math.ceil((width-76*dotsPerMM)/2));
 const module=Math.floor((width-2*padding)/(bits.length+22));
 if(module<2)throw Error('Код слишком длинный для этой этикетки. Увеличьте ширину или используйте короткий внутренний код.');
 const compact=size.height<28,verticalPadding=compact?6:padding;
 const price=product.priceText?.trim();if(!price)throw Error('Укажите цену товара перед печатью этикетки.');
 const priceFont=Math.min(compact?25:32,Math.floor((width-2*padding)/(price.length*.65)));
 if(priceFont<14)throw Error('Цена не помещается на этикетке. Увеличьте её ширину.');
 const y=verticalPadding+priceFont;
 const article='Арт. '+(product.article?.trim()||'—');
 const articleFont=Math.min(compact?17:21,Math.floor((width-2*padding)/Array.from(article).reduce((units,char)=>units+(/[MWШЩЖЮФ@%—]/i.test(char)?1:.75),0)));
 if(articleFont<12)throw Error('Артикул не помещается на этикетке 40 × 20 мм.');
 const articleY=y+articleFont+3;
 const barTop=articleY+5,barBottom=height-verticalPadding-(compact?23:27),barHeight=barBottom-barTop;
 if(barHeight<64)throw Error('Этикетка слишком низкая для читаемого кода. Увеличьте её высоту.');
 const x=Math.floor((width-bits.length*module)/2),bars:string[]=[];
 for(let i=0;i<bits.length;){if(bits[i]==='0'){i++;continue;}let end=i+1;while(bits[end]==='1')end++;bars.push(`<rect x="${x+i*module}" y="${barTop}" width="${(end-i)*module}" height="${barHeight}"/>`);i=end;}
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}mm" height="${size.height}mm" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="white"/><g fill="black" font-family="Arial, sans-serif" text-anchor="middle"><text x="${width/2}" y="${y}" font-size="${priceFont}" font-weight="600">${escape(price)}</text><text x="${width/2}" y="${articleY}" font-size="${articleFont}">${escape(article)}</text><g shape-rendering="crispEdges">${bars.join('')}</g><text x="${width/2}" y="${height-verticalPadding}" font-size="${compact?18:20}">${escape(code)}</text></g></svg>`;
}
export function productLabelsHTML(product:LabelProduct,size:LabelSize,copies:number):string{
 labelCopies(String(copies));const svg=productLabelSVG(product,size);
 return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Этикетка · ${escape(product.name)}</title><style>@page{size:${size.width}mm ${size.height}mm;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:white;color:black}.label{width:${size.width}mm;height:${size.height}mm;margin:0;padding:0;break-inside:avoid;page-break-inside:avoid;break-after:page;page-break-after:always}.label:last-child{break-after:auto;page-break-after:auto}.label svg{display:block;width:100%;height:100%}@media screen{body{padding:12px;background:#eee}.label{margin:0 0 12px;background:white;box-shadow:0 0 0 1px #bbb}}</style></head><body data-receipt-format="productLabels" data-label-width="${size.width}" data-label-height="${size.height}">${Array.from({length:copies},()=>`<section class="label">${svg}</section>`).join('')}</body></html>`;
}
