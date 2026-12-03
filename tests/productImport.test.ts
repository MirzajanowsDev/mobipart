import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseProductFile,prepareProductImport} from '../src/productImport.ts';
import {apply,empty,type Product} from '../src/domain.ts';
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
