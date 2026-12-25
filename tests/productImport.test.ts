import {test} from 'node:test';
import assert from 'node:assert/strict';
import {importPriceComparison,receiptPriceHistory,parseProductFile,prepareProductImport,prepareSelectedProductImport,productImportMatches} from '../src/productImport.ts';
import {prepareReceiptImport,receiptQuote} from '../src/receiptQuote.ts';
import {apply,empty,type Movement,type Product} from '../src/domain.ts';
import {defaultCatalogCategories} from '../src/catalogView.ts';
test('import reads rows, keeps repeated text articles and skips invalid quantities',async()=>{
 const csv='Категория,Название,Артикул,Шт колво\nКабель,Провод,0001,2\nНовая,Товар,ABC,4\nКабель,Повтор,abc,5\nКабель,Ошибка,E,-1';
 const rows=await parseProductFile('goods.csv',new TextEncoder().encode(csv).buffer);
 const result=prepareProductImport(rows,defaultCatalogCategories);
 assert.equal(result.accepted.length,3);assert.equal(result.accepted[0].article,'0001');assert.deepEqual(result.issues.map(x=>x.row),[5]);assert.ok(result.categories.some(x=>x.name==='Новая'));
 const next=apply(empty(),{type:'productImport',products:result.accepted,categories:result.categories,expectedCategories:null},'test','2026-11-17T00:00:00Z');
 assert.equal(next.products[1].stock,4);assert.equal(next.products[1].price,0);assert.equal(next.products[1].cost,0);assert.equal(next.catalogCategories?.length,8);
 assert.equal(next.products[2].article,'abc');
});

test('import preserves all price tiers and defaults missing stock and prices to zero',async()=>{
 const csv='Название;Закупочная цена;Оптовая цена;Продажная цена;Дилерская цена\nЭкран;12,50;15;20;14\nКабель;;;;';
 const rows=await parseProductFile('goods.csv',new TextEncoder().encode(csv).buffer);
 const {accepted,issues}=prepareProductImport(rows,defaultCatalogCategories);
 assert.deepEqual(issues,[]);
 assert.deepEqual(accepted.map(({stock,cost,price,dealerPrice})=>[stock,cost,price,dealerPrice]),[[0,1250,1500,1400],[0,0,0,0]]);
});

test('preview saves edited included rows and imports repeated articles as separate products',async()=>{
 const csv='Категория;Название;Артикул\nЛишняя;Исключён;NEW\nКабель;Правка;NEW\nКабель;Дубликат;OLD\nКабель;Удалён;DEL';
 const rows=await parseProductFile('goods.csv',new TextEncoder().encode(csv).buffer);
 const existing:Product={id:'existing',name:'Провод',article:'old',category:'Кабель',code:'',stock:1,cost:100,price:200,minimum:0};
 const result=prepareSelectedProductImport([
  {...rows[0],included:false},
  {...rows[1],included:true,name:' USB-C ',price:' 12,50 ',quantity:' 3 '},
  {...rows[2],included:true},
 ],defaultCatalogCategories);
 const next=apply({...empty(),products:[existing]},{type:'productImport',products:result.accepted,categories:result.categories,expectedCategories:null},'test','2026-11-17T00:00:00Z');
 assert.deepEqual(next.products.map(({article,name,price,stock})=>[article,name,price,stock]),[['old','Провод',200,1],['NEW','USB-C',1250,3],['OLD','Дубликат',0,0]]);
 assert.deepEqual(result.issues,[]);
 assert.ok(!next.catalogCategories?.some(category=>category.name==='Лишняя'));
});

test('preview compares by article first, then by unambiguous name, and finds the last receipt',()=>{
 const product:Product={id:'old',name:'USB-C Cable',article:'ABC',category:'Кабель',code:'',stock:1,cost:500,price:800,dealerPrice:600,minimum:0};
 const another={...product,id:'another',article:'DEF',name:'Адаптер'};
 const find=productImportMatches([product,another]);
 const row={row:2,category:'',name:' Адаптер ',article:' abc ',quantity:'0',cost:'7',price:'9,50',dealerPrice:'ошибка'};
 assert.equal(find(row)?.product.id,'old');
 assert.equal(find({name:' usb-c  cable ',article:''})?.by,'name');
 const sameArticle={...product,id:'duplicate',name:'Другой переходник'};
 const findRepeated=productImportMatches([product,sameArticle]);
 assert.equal(findRepeated({name:sameArticle.name,article:product.article!})?.product.id,'duplicate');
 assert.throws(()=>findRepeated(row,true),/Несколько товаров/);
 assert.equal(productImportMatches([product,{...product,id:'second'}])({name:product.name,article:''}),undefined);
 assert.deepEqual(importPriceComparison(row,product).map(({before,after})=>[before,after]),[[500,700],[800,950],[600,undefined]]);
 const receipt:Movement={id:'receipt',at:'2026-11-11T10:00:00Z',documentNumber:'НК-00006',title:'Приёмка',kind:'purchase',stockDocument:'supplierReceipt',cash:0,revenue:0,cogs:0,expense:0,category:'Закупка',lines:[{productId:'old',name:product.name,qty:1,cost:450,price:450}]};
 const {prices}=receiptPriceHistory([receipt,{...receipt,at:'2026-11-10T10:00:00Z',lines:[]},{...receipt,at:'2026-11-12T10:00:00Z',voided:true}]);
 assert.deepEqual(prices.get('old'),{cost:450,invoice:receipt});
});

test('invoice import matches existing products and keeps the edited purchase price in the receipt',async()=>{
 const csv='Название;Артикул;Количество;Цена за шт.;Оптовая цена\nКабель;K01;3;450,50;900\nБлок;B02;2;80;120';
 const rows=await parseProductFile('invoice.csv',new TextEncoder().encode(csv).buffer,'receipt');
 const existing:Product={id:'db-id',name:'USB-C',article:'K01',category:'Кабель',code:'',stock:1,cost:40000,price:51000,minimum:0};
 const imported=prepareReceiptImport(rows,[existing],[],()=> 'new-id');
 assert.deepEqual(imported.map(({product,qty,isNew,draftCost})=>[product.id,qty,isNew,draftCost]),[['db-id',3,false,'450,50'],['new-id',2,true,'80']]);
 const quote=receiptQuote(imported,{'db-id':'430,25','new-id':'80'},false,'0');
 assert.equal(quote.total,145075);
 assert.equal(quote.lines[0].product,undefined);
 assert.equal(quote.lines[1].product?.price,12000);
 assert.throws(()=>prepareReceiptImport(rows,[existing],imported,()=> 'another'),/уже есть в накладной/);
});

test('invoice history prefers the selected supplier and preserves the fallback invoice for each product',()=>{
 const create=(id:string,customerName:string,at:string,productId:string,cost:number,documentHidden=false):Movement=>({
  id,customerName,at,documentHidden,title:'Приёмка',kind:'purchase',stockDocument:'supplierReceipt',
  cash:0,revenue:0,cogs:0,expense:0,category:'Закупка',lines:[{productId,name:productId,qty:1,cost,price:cost}],
 });
 const first=create('1','Альфа','2026-11-20T10:00:00Z','a',100);
 const second=create('2','Бета','2026-11-21T10:00:00Z','a',120);
 const fallback=create('3','Бета','2026-11-22T10:00:00Z','b',300);
 const hidden=create('4','Альфа','2026-11-23T10:00:00Z','a',999,true);
 const {prices,lastInvoice}=receiptPriceHistory([first,second,fallback,hidden],'альфа');
 assert.equal(lastInvoice?.id,'1');
 assert.equal(prices.get('a')?.cost,100);
 assert.equal(prices.get('b')?.invoice.id,'3');

});

test('Excel reads exact numeric prices from currency-formatted cells and keeps formatted articles',async()=>{
 const {utils,write}=await import('xlsx');
 const sheet=utils.aoa_to_sheet([
  ['Название','Артикул','Закупочная цена, сом','Оптовая цена (KGS)','Дилерская цена'],
  ['Экран',7,12.5,1234.56,0.1+0.2],
  ['Неверная точность',8,12.555,15,20],
 ]);
 sheet.B2.z='0000';
 for(const address of ['C2','D2','E2','C3'])sheet[address].z='#,##0.00 "сом"';
 const book=utils.book_new();utils.book_append_sheet(book,sheet,'Товары');
 const rows=await parseProductFile('goods.xlsx',write(book,{type:'array',bookType:'xlsx'}));
 const result=prepareProductImport(rows,defaultCatalogCategories);
 assert.deepEqual(result.accepted.map(({article,cost,price,dealerPrice})=>[article,cost,price,dealerPrice]),[['0007',1250,123456,30]]);
 assert.deepEqual(result.issues.map(x=>x.row),[3]);
});

test('CSV preserves fractional prices and adds rows with duplicate articles, including existing articles',async()=>{
 const csv=['Название;Артикул;Закупочная цена;Оптовая цена;Дилерская цена',
  'Существующий;АБ  12;125,50;;',
  'Кабель;XY-01;125,50;1 234.56;1.234,50 сом',
  'Повтор;xy-01;125.50;;',
  'С ведущими нулями;0001;125.50;;',
  'Без ведущих нулей;1;1,234.56;;'].join('\n');
 const rows=await parseProductFile('goods.csv',new TextEncoder().encode(csv).buffer);
 const product:Product={id:'existing',name:'Товар',article:' аб 12 ',category:'Прочее',code:'',stock:0,price:0,cost:0,minimum:0,archived:true};
 const result=prepareProductImport(rows,defaultCatalogCategories);
 assert.deepEqual(result.accepted.map(({article,cost,price,dealerPrice})=>[article,cost,price,dealerPrice]),[
  ['АБ  12',12550,0,0],['XY-01',12550,123456,123450],['xy-01',12550,0,0],['0001',12550,0,0],['1',123456,0,0],
 ]);
 assert.deepEqual(result.issues,[]);
 const command={type:'productImport',products:result.accepted,categories:result.categories,expectedCategories:null} as const;
 const next=apply({...empty(),products:[product]},command,'import','2026-12-02T00:00:00Z');
 assert.equal(next.products.length,6);
 assert.equal(new Set(next.products.map(p=>p.id)).size,6);
 assert.equal(next.products[2].price,123456);
 assert.equal(apply(next,command,'import','2026-12-02T00:00:00Z').products.length,6);
});

test('import reports the row, column and invalid values for every problem it detects',async()=>{
 const csv='Название;Артикул;Количество;Закупочная цена;Оптовая цена;Дилерская цена\n;SKU;2,5;10,005;-5;7,50';
 const rows=await parseProductFile('goods.csv',new TextEncoder().encode(csv).buffer);
 const result=prepareProductImport(rows,defaultCatalogCategories);
 assert.deepEqual(result.accepted,[]);
 assert.equal(result.issues.length,1);
 const [{row,message}]=result.issues;
 assert.equal(row,2);
 for(const detail of ['«Название»','«Количество»: «2,5»','«Закупочная цена»: «10,005»','«Оптовая цена»: «-5»'])assert.ok(message.includes(detail),detail);
 assert.ok(!message.includes('Дилерская цена'));
 await assert.rejects(()=>parseProductFile('empty.csv',new TextEncoder().encode('Название;Артикул').buffer),/После строки заголовков/);
});

test('XLSX imports photos from their anchored product rows and allows rows without photos',async()=>{
 const {default:ExcelJS}=await import('exceljs');
 const workbook=new ExcelJS.Workbook();
 const sheet=workbook.addWorksheet('Товары');
 sheet.getRow(3).values=['Название','Артикул','Фото','Количество'];
 sheet.getRow(4).values=['Экран','A',null,2];
 sheet.getRow(6).values=['Кабель','B',null,1];
 sheet.getRow(7).values=['Чехол','C',null,1];
 const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRfoAAAAASUVORK5CYII=';
 const photoId=workbook.addImage({base64:'data:image/png;base64,'+png,extension:'png'});
 sheet.addImage(photoId,{tl:{col:2.09,row:3.08},ext:{width:50,height:50},editAs:'oneCell'});
 sheet.addImage(photoId,{tl:{col:1,row:6},ext:{width:20,height:20}});
 const buffer=new Uint8Array(await workbook.xlsx.writeBuffer()).buffer;
 const rows=await parseProductFile('goods.xlsx',buffer);
 assert.deepEqual(rows.map(row=>[row.row,row.article,row.photo?.extension]),[[4,'A','png'],[6,'B',undefined],[7,'C',undefined]]);
 assert.deepEqual(rows[0].photo?.bytes,new Uint8Array(Buffer.from(png,'base64')));
 const prepared=prepareProductImport(rows.map(row=>row.photo?{...row,photoUri:'storage://photo.jpg'}:row),defaultCatalogCategories);
 assert.deepEqual(prepared.accepted.map(({photoUri})=>photoUri),['storage://photo.jpg',undefined,undefined]);
 const command={type:'productImport',products:prepared.accepted,categories:prepared.categories,expectedCategories:null} as const;
 assert.deepEqual(apply(empty(),command,'test','2026-12-15T00:00:00Z').products.map(p=>p.photoUri),['storage://photo.jpg',undefined,undefined]);
 assert.ok((await parseProductFile('goods.xlsx',buffer,'receipt')).every(row=>!row.photo));
});
