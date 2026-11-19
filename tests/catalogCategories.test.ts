import {productSearchRank} from '../src/catalogView.ts';
import {test} from 'node:test';
import {strict as a} from 'node:assert';
import {counterColumns,orderProducts,matchesProductCategory,productCategories,readCatalogCategories,matchesCatalogCategory,matchesCatalogProduct,defaultCatalogCategories} from '../src/catalogView.ts';
import {frontCartEntries} from '../src/cartOrder.ts';

test('category buttons select existing Russian and English product names',()=>{
 const names=['Кабель USB Type-C','ЗАРЯДКА 20W','Наушники AirPods','Стекло iPhone','Чехол Samsung','Bluetooth колонка','Головка зарядная'];
 productCategories.forEach((category,i)=>a.equal(matchesProductCategory(names[i],category),true));
 a.equal(matchesProductCategory('USB cable 1m','Кабель'),true);
 a.equal(matchesProductCategory('Чехлы для телефона','Чехол'),true);
 a.equal(matchesProductCategory('Блютус колонка','Блютуз'),true);
 a.equal(matchesProductCategory('Adapter 20W','Головка'),true);
 a.equal(matchesProductCategory('Наушники','Кабель'),false);
 a.equal(matchesProductCategory('Кабель','Чехол'),false);
 a.equal(matchesProductCategory('Любое название',''),true);
});
test('custom categories persist names and search terms, including removing all buttons',()=>{
 const edited=[{...defaultCatalogCategories[0],name:'Провода'},{id:'speaker',name:'Колонка',words:['колонк','speaker']}];
 const saved=readCatalogCategories(JSON.parse(JSON.stringify(edited)));
 a.equal(saved[0].name,'Провода');a.equal(matchesCatalogCategory('Кабель USB',saved[0]),true);
 a.equal(matchesCatalogCategory('Bluetooth speaker 10W',saved[1]),true);
 a.equal(matchesCatalogCategory('Чехол Samsung',saved[1]),false);
 a.deepEqual(readCatalogCategories([]),[]);
 a.throws(()=>readCatalogCategories([...edited,{id:'other',name:'КОЛОНКА',words:[]}]),/категории/);
 a.equal(matchesCatalogCategory('BTA4',defaultCatalogCategories[5]),false);
});
test('cart order keeps newly added products first, even with numeric ids and restored drafts',()=>{
 const cart={'1':2,'2':1,'3':4};
 a.deepEqual(frontCartEntries(cart,['3','1','2']),[['3',4],['1',2],['2',1]]);
 a.deepEqual(frontCartEntries(cart,['1','2','3']),[['1',2],['2',1],['3',4]]);
 a.deepEqual(frontCartEntries({'2':1,'3':0},['missing','3','2','2']),[['2',1]]);
 a.deepEqual(frontCartEntries(cart,[]),[['3',4],['2',1],['1',2]]);
 a.deepEqual(cart,{'1':2,'2':1,'3':4});
});

test('new catalog products appear first without changing stored order',()=>{
 const products=[{id:'old'},{id:'middle'},{id:'new'}] as Parameters<typeof orderProducts>[0];
 a.deepEqual(orderProducts(products,'newest').map(p=>p.id),['new','middle','old']);
 a.deepEqual(products.map(p=>p.id),['old','middle','new']);
 a.deepEqual(orderProducts(products,'oldest').map(p=>p.id),['old','middle','new']);
});


test('prepared JPEG data is decoded without fetching a temporary URL',async()=>{
 const {jpegDataBytes}=await import('../src/photoBytes.ts');
 a.deepEqual(Array.from(jpegDataBytes('data:image/jpeg;base64,/9j/2Q==')),[255,216,255,217]);
 a.throws(()=>jpegDataBytes('data:image/png;base64,AAAA'));
 a.throws(()=>jpegDataBytes('data:image/jpeg;base64,'));
});

test('выбранная категория определяет фильтр, а старые товары находятся по названию',()=>{
 const [cable,charger]=defaultCatalogCategories;
 const categories=defaultCatalogCategories;
 a.equal(matchesCatalogProduct({name:'A115',category:'Кабель'},cable,categories),true);
 a.equal(matchesCatalogProduct({name:'Зарядка A115',category:'Кабель'},charger,categories),false);
 a.equal(matchesCatalogProduct({name:'Зарядка A115',category:'Прочее'},charger,categories),true);
 a.equal(matchesCatalogProduct({name:'A115',category:'Кабель'},undefined,categories),true);
 a.equal(matchesCatalogProduct({name:'Samsung A115',category:'Кабель'},{id:'pdf-brand-Samsung',name:'Samsung',words:['Samsung']},categories),true);
});

test('desktop counter keeps room for product names next to the cart',()=>{
 const columns=counterColumns(605);
 const remaining=605-52-24-columns.photo-columns.article-columns.code-columns.price-columns.stock-columns.action-6*columns.gap;
 a.ok(remaining>=100);
 a.equal(columns.spacious,false);
 a.equal(counterColumns(1400).spacious,true);
});
import {apply,empty} from '../src/domain.ts';
test('категории сохраняются вместе с филиалом и переименование обновляет товары',()=>{
 const at='2026-01-01T00:00:00Z';let s=empty();
 s=apply(s,{type:'product',product:{id:'c',name:'USB',category:'Кабель',price:100,cost:50,stock:3,minimum:0,code:''}},'p',at);
 const previous=[{id:'cable',name:'Кабель',words:['кабель']}],categories=[{id:'cable',name:'Провода',words:['провод']}];
 s=apply(s,{type:'catalogCategories',previous,categories,expected:null},'categories',at);
 a.deepEqual(s.catalogCategories,categories);a.equal(s.products[0].category,'Провода');a.equal(s.products[0].stock,3);
 a.throws(()=>apply(s,{type:'catalogCategories',previous,categories,expected:null},'stale',at),/изменились/);
 s=apply(s,{type:'catalogCategories',previous:categories,categories:[],expected:categories},'delete',at);
 a.equal(s.products[0].category,'Прочее');a.equal(s.products[0].stock,3);
});


test('search keeps article, name, QR-like code and numeric barcode in priority order',()=>{
 const empty={article:'',name:'',code:'',category:''};
 const rank=(fields:Partial<typeof empty>)=>productSearchRank({...empty,...fields},'123');
 const ranks=[rank({article:'A-123'}),rank({name:'123'}),rank({code:'qr:123'}),rank({code:'123'}),rank({category:'123'})];
 a.deepEqual(ranks,ranks.slice().sort((l,r)=>l-r));
 a.ok(ranks.every((value,index)=>index===0||value>ranks[index-1]));
 a.equal(rank({name:'unrelated'}),Infinity);
});
