import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseProductFile,prepareProductImport} from '../src/productImport.ts';
import {apply,empty} from '../src/domain.ts';
import {defaultCatalogCategories} from '../src/catalogView.ts';
test('import reads rows, preserves text articles, skips duplicate articles and invalid quantities',async()=>{
 const csv='Категория,Название,Артикул,Шт колво\nКабель,Провод,0001,2\nНовая,Товар,ABC,4\nКабель,Повтор,abc,5\nКабель,Ошибка,E,-1';
 const rows=await parseProductFile('goods.csv',new TextEncoder().encode(csv).buffer);
 const result=prepareProductImport(rows,[],defaultCatalogCategories);
 assert.equal(result.accepted.length,2);assert.equal(result.accepted[0].article,'0001');assert.deepEqual(result.issues.map(x=>x.row),[4,5]);assert.ok(result.categories.some(x=>x.name==='Новая'));
 const next=apply(empty(),{type:'productImport',products:result.accepted,categories:result.categories,expectedCategories:null},'test','2026-11-17T00:00:00Z');
 assert.equal(next.products[1].stock,4);assert.equal(next.products[1].price,0);assert.equal(next.products[1].cost,0);assert.equal(next.catalogCategories?.length,8);
 assert.throws(()=>apply(next,{type:'productImport',products:result.accepted,categories:result.categories,expectedCategories:next.catalogCategories!},'other','2026-11-17T00:00:00Z'),/Артикул/);
});

test('import preserves all price tiers and defaults missing stock and prices to zero',async()=>{
 const csv='Название;Закупочная цена;Оптовая цена;Продажная цена;Дилерская цена\nЭкран;12,50;15;20;14\nКабель;;;;';
 const rows=await parseProductFile('goods.csv',new TextEncoder().encode(csv).buffer);
 const {accepted,issues}=prepareProductImport(rows,[],defaultCatalogCategories);
 assert.deepEqual(issues,[]);
 assert.deepEqual(accepted.map(({stock,cost,price,dealerPrice})=>[stock,cost,price,dealerPrice]),[[0,1250,1500,1400],[0,0,0,0]]);
});
