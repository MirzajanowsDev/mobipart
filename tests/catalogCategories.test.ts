import {productSearchRank,withPendingProductArchives} from '../src/catalogView.ts';
import {test} from 'node:test';
import {strict as a} from 'node:assert';
import {catalogCategoryFilter,catalogCategoryLabel,groupCatalogCategories,counterColumns,orderProducts,matchesProductCategory,productCategories,readCatalogCategories,matchesCatalogCategory,matchesCatalogProduct,defaultCatalogCategories} from '../src/catalogView.ts';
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
 const named=products.map((p,i)=>({...p,name:['Galaxy A12','iPhone','galaxy A2'][i]}));
 a.deepEqual(orderProducts(named,'alphabetical').map(p=>p.id),['new','old','middle']);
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

test('part groups shorten display names and filter the same stored categories',()=>{
 const categories=[{id:'samsung',name:'SAMSUNG CH-GLASS ЭКРАНЫ',words:['Samsung экран']},
  {id:'redmi',name:'REDMI  WF  ЭКРАНЫ',words:['Redmi экран']},
  {id:'glass',name:'IPHONE СТЕКЛО + OCA',words:['стекло']},
  {id:'covers',name:'SAMSUNG ЗАДНЯЯ КРЫШКА',words:['крышка']}];
 const groups=groupCatalogCategories(categories),screens=groups.find(g=>g.name==='Экраны')!;
 a.deepEqual(screens.entries.map(entry=>entry.label),['Redmi WF','Samsung CH-GLASS']);
 a.equal(catalogCategoryLabel(groups,'redmi'),'Экраны · Redmi WF');
 a.equal(screens.entries[0].category,categories[1]);
 const whole=catalogCategoryFilter(groups,screens.id,categories);
 a.ok(whole({name:'Не совпадает с ключевым словом',category:'redmi wf экраны'}));
 a.ok(whole({name:'Samsung экран A12',category:'Прочее'}));
 a.equal(whole({name:'Samsung экран',category:categories[2].name}),false);
 const leaf=catalogCategoryFilter(groups,'redmi',categories);
 a.equal(leaf({name:'Samsung',category:categories[0].name}),false);
 a.ok(leaf({name:'Редми',category:categories[1].name}));
});

test('pending archive and restore update the visible catalogue without changing the confirmed store',()=>{
 const confirmed=empty();
 const stamp='2026-12-08T12:00:00Z';
 const product={id:'a',name:'USB-C',code:'',category:'Кабель',price:100,cost:50,stock:3,minimum:1};
 const archived={...product,id:'b',archived:true,archivedAt:stamp};
 const unchanged={...product,id:'c'};
 confirmed.products=[product,archived,unchanged];
 const pending=new Map([['a',{archived:true,at:stamp}],['b',{archived:false,at:stamp}]]);

 const local=withPendingProductArchives(confirmed,pending);
 a.deepEqual(local?.products.filter(item=>!item.archived).map(item=>item.id),['b','c']);
 a.equal(local?.products[0].archivedAt,stamp);
 a.equal(local?.products[1].archivedAt,undefined);
 a.equal(local?.products[2],unchanged);
 a.equal(confirmed.products[0].archived,undefined);
 a.equal(confirmed.products[1].archivedAt,stamp);

 pending.delete('a');
 a.deepEqual(withPendingProductArchives(confirmed,pending)?.products.filter(item=>!item.archived).map(item=>item.id),['a','b','c']);
 pending.clear();
 a.equal(withPendingProductArchives(confirmed,pending),confirmed);
});