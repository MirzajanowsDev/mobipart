import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {ean13,generateProductCode,labelSize,labelCopies,productLabelSVG,productLabelsHTML} from '../src/productLabels.ts';
const product={name:'Термометр HL-E31',article:'ACC-001',code:'2000000000015',priceText:'1 250 сом'};
test('EAN-13 получает правильную контрольную цифру и уникальный внутренний код',()=>{
 assert.equal(ean13('400638133393'),'4006381333931');assert.equal(ean13('200000000001'),product.code);
 const values=[1,1,2];const generated=generateProductCode([product.code],()=>values.shift()!);assert.equal(generated,ean13('200000000002'));assert.equal(generated.length,13);
 assert.throws(()=>generateProductCode([product.code],()=>1),/свободный код/);
});
test('Размер этикетки и число копий проверяются до печати',()=>{
 assert.deepEqual(labelSize('40','30'),{width:40,height:30});assert.deepEqual(labelSize('50,5','30'),{width:50.5,height:30});
 for(const [w,h] of [['','30'],['0','30'],['83','30'],['40','201'],['40','NaN']])assert.throws(()=>labelSize(w,h));
 assert.equal(labelCopies('200'),200);for(const raw of ['0','201','2.5','-1',''])assert.throws(()=>labelCopies(raw));
});
test('Векторный штрихкод соответствует 203 dpi и помещается с белыми полями',()=>{
 const svg=productLabelSVG(product,{width:40,height:30});assert.match(svg,/width="40mm" height="30mm"/);assert.match(svg,/viewBox="0 0 320 240"/);assert.match(svg,/crispEdges/);
 const bars=[...svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/g)];assert.ok(bars.length>20);
 for(const bar of bars){const [x,y,w,h]=bar.slice(1).map(Number);assert.ok(x>=22&&x+w<=298);assert.equal(w%2,0);assert.ok(y>0&&y+h<240);assert.ok(h>=64);}
});
test('Существующие коды сохраняются; слишком длинные и неподходящие коды не печатаются',()=>{
 assert.match(productLabelSVG({...product,code:'ABC-001'},{width:40,height:30}),/ABC-001/);
 assert.throws(()=>productLabelSVG({...product,code:'https://example.com/'+ 'a'.repeat(40)},{width:40,height:30}),/слишком длинный/);
 assert.throws(()=>productLabelSVG({...product,code:'ТЕСТ'},{width:40,height:30}),/цифры и латиницу/);
});
test('Этикетка 40 × 20 мм вмещает цену и читаемый штрихкод без названия',()=>{
 const size={width:40,height:20},svg=productLabelSVG(product,size);
 assert.match(svg,/viewBox="0 0 320 160"/);assert.match(svg,/1 250 сом/);assert.doesNotMatch(svg,/Термометр/);
 const bars=[...svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/g)];assert.ok(bars.length>20);
 for(const bar of bars){const [x,y,w,h]=bar.slice(1).map(Number);assert.ok(x>=22&&x+w<=298);assert.equal(w%2,0);assert.ok(h>=64);assert.ok(y+h<140);}
 assert.match(productLabelsHTML(product,size,2),/@page\{size:40mm 20mm;margin:0/);
});
test('Каждая копия занимает отдельную этикетку, пользовательский текст экранирован',()=>{
 const html=productLabelsHTML({...product,name:'<script>"Товар"</script>',article:'<IMG>',priceText:'<b>25</b> USD'},{width:40,height:30},3);
 assert.match(html,/@page\{size:40mm 30mm;margin:0/);assert.equal((html.match(/<section class="label">/g)||[]).length,3);assert.doesNotMatch(html,/<script>|<IMG>/);assert.match(html,/&lt;/);
});

test('Этикетка сохраняет выбранную валюту и не печатает неизвестную цену',()=>{
 assert.match(productLabelSVG({...product,priceText:'14,20 $'},{width:40,height:20}),/14,20 \$/);
 assert.throws(()=>productLabelSVG({...product,priceText:''},{width:40,height:20}),/цену товара/);
 assert.match(productLabelSVG({...product,priceText:'0 сом'},{width:40,height:20}),/0 сом/);
});

test('этикетка 40 × 20 мм содержит цену, артикул и штрихкод и печатается отдельными страницами',()=>{
 const size={width:40,height:20};
 const svg=productLabelSVG({...product,article:'КР-42&7'},size);
 assert.match(svg,/width="40mm" height="20mm"/);
 assert.match(svg,/>1 250 сом<\/text>/);
 assert.match(svg,/>Арт\. КР-42&amp;7<\/text>/);
 assert.match(svg,/>2000000000015<\/text>/);
 assert.match(svg,/<g shape-rendering="crispEdges"><rect/);
 assert.match(productLabelSVG({...product,article:undefined},size),/>Арт\. —<\/text>/);
 const html=productLabelsHTML(product,size,2);
 assert.match(html,/@page\{size:40mm 20mm;margin:0/);
 assert.equal((html.match(/<section class="label">/g)||[]).length,2);
});
