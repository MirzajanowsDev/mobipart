import { test } from 'node:test';
import { strict as a } from 'node:assert';
import { apply, discountAmount, empty, expenseCategoryNames, money, movementDisplayTitle, periodStart, totals, storeReport, sample } from '../src/domain.ts';
import { saleReceipt, receiptHTML, thermalReceiptHTML, hasSaleDocument } from '../src/receipt.ts';
import { decodePhotoSignature, encodePhotoSignature, matchProductPhotos, photoMatchSize, photoSignature } from '../src/photoMatch.ts';
import { catalogExcel } from '../src/catalogExcel.ts';
import { catalogHTML, prepareCatalogPhotos, selectCatalogProducts } from '../src/catalog.ts';
import {activityValue,activityActor} from '../src/activity.ts';
const at='2026-09-20T10:00:00Z';

test('артикул хранится отдельно от штрихкода и сохраняется при старом формате редактирования',()=>{
 const product={id:'article-product',name:'Товар',code:'2000000008073',article:'  HWB-06431  ',category:'Прочее',price:125000,cost:72000,stock:2,minimum:3};
 const created=apply(empty(),{type:'product',product},'article-create',at);
 a.equal(created.products[0].article,'HWB-06431');a.equal(created.products[0].code,'2000000008073');
 const {article,...legacyProduct}=created.products[0];
 const edited=apply(created,{type:'productUpdate',product:{...legacyProduct,name:'Новое имя'}},'article-legacy-edit',at);
 a.equal(edited.products[0].article,'HWB-06431');
 const cleared=apply(edited,{type:'productUpdate',product:{...edited.products[0],article:''}},'article-clear',at);
 a.equal(cleared.products[0].article,'');
 a.throws(()=>apply(empty(),{type:'product',product:{...product,article:'x'.repeat(101)}},'article-invalid',at),/Артикул/);
});

test('название магазина меняется без потери данных и защищено от устаревших изменений',()=>{
 const original=empty();const changed=apply(original,{type:'storeName',name:'  Маркет Абдуллох  ',expected:original.name},'name',at);
 a.equal(changed.name,'Маркет Абдуллох');a.equal(original.name,'Mobipart');a.deepEqual(changed.products,original.products);
 a.throws(()=>apply(changed,{type:'storeName',name:'Другой',expected:original.name},'name2',at));
 a.throws(()=>apply(changed,{type:'storeName',name:'   ',expected:changed.name},'name3',at));
});

test('стоимость остатков по двум ценам не зависит от отчётного периода',()=>{
 const s=fixture();s.products.push({...s.products[0],id:'archived',archived:true,stock:999});
 const week=storeReport(s,'2026-10-04','2026-10-10'),month=storeReport(s,'2026-10-01','2026-10-10');
 a.equal(week.stockCost,800000);a.equal(week.stockValue,2000000);
 a.equal(month.stockCost,week.stockCost);a.equal(month.stockValue,week.stockValue);
 a.equal(storeReport(empty()).stockCost,0);
});

test('расход вычитается по своей дате, редактирование переносит период и сохраняет историю',()=>{
 let s=apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],paid:1000000,contactId:'',customerName:'Клиент',due:''},'sale','2026-10-05T10:00:00Z');
 s=apply(s,{type:'expense',amount:10000,category:'Доставка',note:'Курьер',date:'2026-10-05'},'expense','2026-10-10T10:00:00Z');
 const week=storeReport(s,'2026-10-04','2026-10-10');
 a.equal(week.expenses,10000);a.equal(week.netProfit,week.grossProfit-10000);
 const original=s.movements.find(m=>m.id==='expense')!;
 const edit={type:'expenseUpdate' as const,expenseId:'expense',expectedMovement:original,amount:20000,category:'Аренда',note:'Октябрь',date:'2026-10-02'};
 s=apply(s,edit,'edit','2026-10-10T11:00:00Z');
 a.equal(storeReport(s,'2026-10-04','2026-10-10').expenses,0);
 a.equal(storeReport(s,'2026-10-01','2026-10-10').expenses,20000);
 const changed=s.movements.find(m=>m.id==='expense')!;
 a.equal(changed.cash,-20000);a.equal(changed.title,'Октябрь');
 a.deepEqual(changed.expenseHistory,[{changedAt:'2026-10-10T11:00:00Z',at:original.at,amount:10000,category:'Доставка',note:'Курьер'}]);
 a.equal(apply(s,edit,'edit',at),s);
 a.throws(()=>apply(s,edit,'stale',at),/изменилась/);
 a.throws(()=>apply(s,{...edit,expectedMovement:changed,date:'2026-02-30'},'bad-date',at),/Дата/);
 a.throws(()=>apply(s,{...edit,expectedMovement:changed,amount:0},'bad-amount',at));
});

test('шестой показатель: текущий остаток по продажным ценам, без корзины и зависимости от периода',()=>{
 let s=apply(empty(),{type:'product',product:{id:'p',name:'Товар',code:'',category:'Тест',price:1500,cost:500,stock:3,minimum:0}},'p',at);
 a.equal(storeReport(s,'2099-01-01').stockValue,4500);
 s=apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:1500,contactId:'',customerName:'Клиент',due:''},'sale',at);
 a.equal(storeReport(s).stockValue,3000);
 s=apply(s,{type:'productUpdate',product:{...s.products[0],price:2000}},'price',at);
 a.equal(storeReport(s).stockValue,4000);
 s=apply(s,{type:'productArchive',productId:'p',archived:true},'archive',at);
 a.equal(storeReport(s).stockValue,0);a.equal(storeReport(empty()).stockValue,0);
});

test('история показывает суммы, понятные статусы и логин автора',()=>{
 a.equal(activityValue('Оптовая цена',1500),'15 сом');
 a.equal(activityValue('Вид долга','receivable'),'Нам должны');
 a.equal(activityValue('Вид долга','payable'),'Мы должны');
 a.equal(activityValue('Напоминание',true),'Приостановлено');
 a.equal(activityValue('Напоминание',false),'Включено');
 a.equal(activityValue('Статус',true),'В корзине');
 a.equal(activityValue('Сумма',null),'—');
 a.equal(activityActor('seller.login'),'seller.login');
 a.equal(activityActor('old@example.test'),'old');
 a.equal(activityActor(''),'Пользователь');
});

test('черновики обоих видов не изменяют склад, деньги и долги и удаляются отдельно',()=>{
 for(const kind of ['payment','receipt'] as const){const base=empty(),s=apply(base,{type:'draftSave',kind,values:{paid:'10'},cart:{p:1}},'draft',at);
  a.deepEqual(totals(s),totals(base));a.deepEqual(s.movements,base.movements);a.equal(s.drafts?.[0].expiresAt,'2026-10-20T10:00:00.000Z');
  const deleted=apply(s,{type:'draftDelete',draftId:'draft'},'delete',at);a.deepEqual(deleted.drafts,[]);a.deepEqual(deleted.debts,base.debts);
 }
});
test('изменение черновика сохраняет срок, устаревшие изменения и истёкший срок блокируются',()=>{
 const s=apply(empty(),{type:'draftSave',kind:'receipt',values:{paid:'10'},cart:{p:1}},'draft',at),original=s.drafts![0];
 const command={type:'draftSave' as const,draftId:'draft',expectedDraft:original,kind:'receipt' as const,values:{paid:'20'},cart:{p:1}};
 const updated=apply(s,command,'edit','2026-10-01T10:00:00Z');a.equal(updated.drafts?.length,1);a.equal(updated.drafts?.[0].expiresAt,original.expiresAt);
 a.throws(()=>apply(updated,command,'stale','2026-10-02T10:00:00Z'),/изменилась/);
 a.throws(()=>apply(updated,{type:'draftDelete',draftId:'draft'},'late',original.expiresAt),/истёк/);
});
test('подтверждение оплаты из черновика не даёт провести продажу дважды',()=>{
 let s=apply(empty(),{type:'product',product:{id:'p',name:'Товар',code:'',category:'Тест',price:1000,cost:500,stock:2,minimum:0}},'product',at);
 s=apply(s,{type:'draftSave',kind:'payment',values:{paid:'10',documentEnabled:'false'},cart:{p:1}},'draft',at);
 const sale={type:'sale' as const,draftId:'draft',lines:[{productId:'p',qty:1}],paid:1000,contactId:'',customerName:'Клиент',due:'',documentEnabled:false,sellerLogin:'cashier_2'};
 s=apply(s,sale,'sale',at);a.equal(s.products[0].stock,1);a.equal(s.movements[0].sellerLogin,'cashier_2');a.deepEqual(s.drafts,[]);a.equal(hasSaleDocument(s.movements[0]),false);
 a.equal(apply(s,sale,'sale',at),s);a.throws(()=>apply(s,sale,'second-sale',at),/истёк/);
});
test('отчёт признаёт выручку и прибыль в день продажи, а оплаты долга в кассе',()=>{
 let s=empty();
 s=apply(s,{type:'contact',contact:{id:'c',name:'Клиент',phone:'+996700111222',note:''}},'contact',at);
 s=apply(s,{type:'product',product:{id:'p',name:'Товар',code:'',category:'Тест',price:150000,cost:100000,stock:1,minimum:0}},'product',at);
 s=apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:50000,contactId:'c',due:'2026-10-01'},'sale',at);
 let r=storeReport(s,'2026-09-01','2026-09-30');
 a.equal(r.goodsReceived,100000);a.equal(r.arrival,0);a.equal(r.salesReceived,50000);a.equal(r.salesRevenue,150000);a.equal(r.salesOnCredit,100000);a.equal(r.grossProfit,50000);
 s=apply(s,{type:'expense',amount:10000,category:'Доставка',note:''},'expense',at);
 r=storeReport(s,'2026-09-01','2026-09-30');a.equal(r.netProfit,40000);a.equal(r.turnover,60000);a.equal(r.cashBalance,40000);
 s=apply(s,{type:'payment',debtId:'sale-debt',amount:40000},'part','2026-10-02T12:00:00Z');
 r=storeReport(s,'2026-10-01','2026-10-31');a.equal(r.arrival,40000);a.equal(r.salesReceived,40000);a.equal(r.salesRevenue,0);a.equal(r.netProfit,0);
 s=apply(s,{type:'payment',debtId:'sale-debt',amount:60000},'finish','2026-10-03T12:00:00Z');
 r=storeReport(s,'2026-10-01','2026-10-31');a.equal(r.arrival,100000);a.equal(r.salesReceived,100000);a.equal(r.netProfit,0);
 a.equal(storeReport(s,'','2026-10-31').netProfit,40000);
});
test('полностью неоплаченная продажа учитывается в прибыли, а удалённый расход исключается',()=>{
 let s=fixture();
 s=apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:0,contactId:'c',due:'2026-10-01'},'credit',at);
 s=apply(s,{type:'expense',amount:20000,category:'Транспорт',note:''},'expense',at);
 const before=storeReport(s,'2026-09-01','2026-09-30');
 a.equal(before.salesRevenue,1000000);a.equal(before.salesOnCredit,1000000);a.equal(before.salesReceived,0);
 a.equal(before.grossProfit,1000000-s.products[0].cost);a.equal(totals(s).receivable,1000000);
 const expense=s.movements.find(m=>m.id==='expense')!;
 const command={type:'expenseVoid' as const,expenseId:expense.id,expectedMovement:expense};
 s=apply(s,command,'delete',at);
 const after=storeReport(s,'2026-09-01','2026-09-30');
 a.equal(after.expenses,0);a.equal(after.cashOut,0);a.equal(after.netProfit,before.netProfit+20000);
 a.equal(s.movements.find(m=>m.id==='expense')?.voided,true);a.equal(apply(s,command,'delete',at),s);
});
test('приход сохраняет стоимость поставок после продажи, удаления и переоценки товара',()=>{
 let s=empty();
 s=apply(s,{type:'product',product:{id:'p',name:'Товар',code:'',category:'Тест',price:1500,cost:1000,stock:1,minimum:0,receivedCost:99999}},'product',at);
 s=apply(s,{type:'purchase',productId:'p',qty:2,cost:2000,paid:4000,contactId:'',due:''},'purchase',at);
 a.equal(storeReport(s).goodsReceived,5000);
 s=apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:1500,contactId:'',customerName:'Клиент',due:''},'sale',at);
 s=apply(s,{type:'productUpdate',product:{...s.products[0],cost:9999,receivedCost:1}},'reprice',at);
 a.equal(storeReport(s).goodsReceived,5000);
 s=apply(s,{type:'productArchive',productId:'p',archived:true},'archive',at);a.equal(storeReport(s).goodsReceived,5000);
 s=apply(s,{type:'saleVoid',saleId:'sale'},'void',at);a.equal(storeReport(s).goodsReceived,5000);a.equal(storeReport(s).salesReceived,0);
});
test('погашение начального долга — полученные деньги, оплата поставщику — выплата, без прибыли',()=>{
 let s=fixture();
 s=apply(s,{type:'debt',contactId:'c',side:'receivable',amount:1000,due:'2026-10-01'},'opening',at);
 s=apply(s,{type:'payment',debtId:'opening-debt',amount:500},'received',at);
 s=apply(s,{type:'debt',contactId:'c',side:'payable',amount:300,due:'2026-10-01'},'supplier',at);
 s=apply(s,{type:'payment',debtId:'supplier-debt',amount:300},'sent',at);
 const r=storeReport(s);a.equal(r.salesReceived,500);a.equal(r.openingDebtReceived,500);a.equal(r.grossProfit,0);a.equal(r.turnover,800);a.equal(r.cashBalance,200);
});
test('погашения и их отмена меняют кассу в своём периоде',()=>{
 let s=fixture();s.products[0].price=3;s.products[0].cost=1;
 s=apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:1,contactId:'c',due:'2026-10-01'},'sale',at);
 s=apply(s,{type:'payment',debtId:'sale-debt',amount:1},'payment','2026-10-02T12:00:00Z');
 s=apply(s,{type:'payment',debtId:'sale-debt',amount:1},'future','2026-11-02T12:00:00Z');
 a.equal(storeReport(s,'2026-09-01','2026-09-30').salesReceived,1);
 a.equal(storeReport(s,'2026-10-01','2026-10-31').netProfit,0);
 a.equal(storeReport(s,'2026-11-01','2026-11-30').netProfit,0);
 const m=s.movements.find(m=>m.id==='payment')!;
 s=apply(s,{type:'paymentVoid',paymentId:m.id,expectedMovement:m},'cancel',at);
 a.equal(storeReport(s,'2026-10-01','2026-10-31').salesReceived,0);
});
test('контакты: изменение, сброс согласия при смене номера, удаление без потери истории',()=>{
 let s=fixture();s.contacts[0].whatsappConsent=true;
 s=apply(s,{type:'contactUpdate',expectedContact:s.contacts[0],contact:{id:'c',name:'Новое имя',phone:'+996700999222',note:'Заметка'}},'edit',at);
 a.equal(s.contacts[0].name,'Новое имя');a.equal(s.contacts[0].whatsappConsent,false);
 s=apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:1000000,contactId:'c',due:''},'sale',at);
 s=apply(s,{type:'contactDelete',contactId:'c',expectedContact:s.contacts[0]},'delete',at);
 a.equal(s.contacts[0].archived,true);a.equal(saleReceipt(s,'sale').customerName,'Новое имя');
 a.throws(()=>apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:1000000,contactId:'c',due:''},'bad',at));
 s=apply(s,{type:'contact',contact:{id:'new',name:'Новый клиент',phone:'+996700999222',note:''}},'new',at);a.equal(s.contacts.length,2);
});
test('контакты: нельзя удалить контакт с долгом, перезаписать изменённый или дублировать номер',()=>{
 let s=fixture();const original={...s.contacts[0]};
 s=apply(s,{type:'debt',contactId:'c',side:'receivable',amount:1000,due:'2026-10-01'},'debt',at);
 a.throws(()=>apply(s,{type:'contactDelete',contactId:'c',expectedContact:s.contacts[0]},'delete',at),/погасите/);
 s=apply(s,{type:'contactUpdate',expectedContact:original,contact:{...original,name:'Изменён'}},'edit',at);
 a.throws(()=>apply(s,{type:'contactUpdate',expectedContact:original,contact:{...original,name:'Другой'}},'stale',at),/изменился/);
 s=apply(s,{type:'contact',contact:{id:'other',name:'Другой',phone:'+996700333444',note:''}},'other',at);
 a.throws(()=>apply(s,{type:'contactUpdate',expectedContact:s.contacts[0],contact:{...s.contacts[0],phone:'+996700333444'}},'duplicate',at),/уже есть/);
});
test('продажа без A4 сохраняет склад, оплату и долг, но не выдаёт документ',()=>{
 const command={type:'sale' as const,lines:[{productId:'p',qty:1}],paid:300000,contactId:'c',due:'2026-10-01'};
 const enabled=apply(fixture(),command,'sale',at);
 const disabled=apply(fixture(),{...command,documentEnabled:false},'sale',at);
 a.deepEqual(totals(disabled),totals(enabled));a.deepEqual(disabled.products,enabled.products);a.deepEqual(disabled.debts,enabled.debts);
 a.equal(hasSaleDocument(enabled.movements[0]),true);a.equal(hasSaleDocument(disabled.movements[0]),false);
 a.throws(()=>saleReceipt(disabled,'sale'),/без документа A4/);
 const legacy={...enabled.movements[0]};delete legacy.documentEnabled;a.equal(hasSaleDocument(legacy),true);
});
test('A4 сохраняет автора продажи после редактирования и показывает данные владельца',()=>{
 let s=apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],paid:1000000,contactId:'',customerName:'Клиент',due:'',sellerEmail:'seller<&>@example.com'},'sale',at);
 const original=s.movements[0];
 s=apply(s,{type:'saleUpdate',saleId:'sale',expectedMovement:original,sale:{type:'sale',lines:[{productId:'p',qty:1}],paid:1000000,contactId:'',customerName:'Клиент',due:'',sellerEmail:'editor@example.com'}},'edit',at);
 a.equal(saleReceipt(s,'sale').sellerEmail,'seller<&>@example.com');
 const html=receiptHTML(saleReceipt(s,'sale'));
 a.match(html,/Администратор: Mobipart/);a.doesNotMatch(html,/Продавец|editor/);a.doesNotMatch(html,/Телефон владельца|553 555 525|Abdulloh/);a.doesNotMatch(html,/@example.com/);
});
test('заголовок операции показывает номер документа только один раз',()=>{
 a.equal(movementDisplayTitle({documentNumber:'PR-000012',title:'Sales PR-000012'}),'Sales PR-000012');
 a.equal(movementDisplayTitle({documentNumber:'PR-000012',title:'Продажа · 2 ед.'}),'PR-000012 · Продажа · 2 ед.');
 a.equal(movementDisplayTitle({title:'Расход'}),'Расход');
});
function fixture(){let s=empty();s.contacts.push({id:'c',name:'Тест',phone:'+996700111222',note:''});s.products.push({id:'p',name:'Товар',code:'123',category:'Тест',price:1000000,cost:400000,stock:2,minimum:1});return s;}
test('каталог PDF включает все активные товары или только выбранные',()=>{
 const p=fixture().products[0],products=[p,{...p,id:'other',name:'Другой товар'},{...p,id:'archived',archived:true}];
 a.deepEqual(selectCatalogProducts(products).map(p=>p.id),['other','p']);
 a.deepEqual(selectCatalogProducts(products,new Set(['other','archived','missing'])).map(p=>p.id),['other']);
 a.equal(selectCatalogProducts(products,new Set()).length,0);
});
test('каталог без цен не содержит цены продажи, закупки и складских данных',()=>{
 const p={...fixture().products[0],price:123456,cost:987654,stock:789,photoUri:'storage://private/path'};
 const without=catalogHTML('Магазин',[p],{includePhotos:false,price:'none'});
 a.doesNotMatch(without,/Цена, сом|Цены в сомах|1[\u00a0\u202f]234,56|9[\u00a0\u202f]876,54|789|storage:\/\//);
 const withPrice=catalogHTML('Магазин',[p],{includePhotos:false,price:'wholesale'});
 a.match(withPrice,/Оптовая цена, сом/);a.match(withPrice,/1[\u00a0\u202f]234,56/);
 a.doesNotMatch(withPrice,/9[\u00a0\u202f]876,54|789|storage:\/\//);
});
test('каталог экранирует текст и принимает только встроенные JPEG-фотографии',()=>{
 const p={...fixture().products[0],name:'<Товар & "имя">',category:'<категория>',code:'<код>'};
 const photo={data:'data:image/jpeg;base64,YWJj',width:40,height:20};
 const html=catalogHTML('<магазин>',[p],{includePhotos:true,price:'dealer'},new Map([[p.id,photo]]));
 a.match(html,/@page\{size:A4 portrait/);a.match(html,/&lt;Товар &amp; &quot;имя&quot;&gt;/);
 a.match(html,/&lt;магазин&gt;/);a.doesNotMatch(html,/категория|&lt;код&gt;/);a.match(html,/Дилерская цена, сом/);
 a.match(html,/src="data:image\/jpeg;base64,YWJj"/);
 const unsafe=catalogHTML('Магазин',[p],{includePhotos:true,price:'none'},new Map([[p.id,{...photo,data:'https://example.com/private-photo'}]]));
 a.doesNotMatch(unsafe,/<img|https:\/\//);
 const noPhotos=catalogHTML('Магазин',[p],{includePhotos:false,price:'none'},new Map([[p.id,photo]]));
 a.doesNotMatch(noPhotos,/<img|>Фото<|class="price"/);
});
test('поиск по фото ранжирует похожий товар и пропускает недоступные фотографии',async()=>{
 const signature=(kind:'screen'|'case',light=0)=>{
  const pixels=new Uint8Array(photoMatchSize*photoMatchSize*4);
  for(let y=0;y<photoMatchSize;y++)for(let x=0;x<photoMatchSize;x++){
   const part=kind==='screen'?x>13&&x<50&&y>5&&y<59:y>25&&y<39;
   const rgb=part?(kind==='screen'?[40,65,128]:[135,38,32]):[222,222,222];
   pixels.set([...rgb.map(value=>value+light),255],(y*photoMatchSize+x)*4);
  }
  return photoSignature(pixels);
 };
 const p=fixture().products[0],screen=signature('screen'),phoneCase=signature('case');
 const products=[{...p,id:'case',photoUri:'case'},{...p,id:'screen',photoUri:'screen'},{...p,id:'missing',photoUri:'missing'},{...p,id:'without-photo'}];
 const progress:number[]=[];
 const result=await matchProductPhotos(products,signature('screen',12),async uri=>{
  if(uri==='missing')throw Error('missing');
  return uri==='screen'?screen:phoneCase;
 },new AbortController().signal,done=>progress.push(done));
 a.equal(result.matches[0]?.product.id,'screen');
 a.equal(result.unavailable,1);
 a.equal(progress.at(-1),3);
});
test('поиск показывает локальные совпадения до загрузки остальных фотографий',async()=>{
 const p=fixture().products[0],signature=photoSignature(new Uint8Array(photoMatchSize*photoMatchSize*4).fill(80));
 const restored=decodePhotoSignature(encodePhotoSignature(signature));
 a.deepEqual(restored,signature);
 const photos=[{...p,id:'slow',photoUri:'storage://slow'},{...p,id:'ready',photoUri:'storage://ready'}];
 const controller=new AbortController();
 const events:string[]=[];
 const result=await matchProductPhotos(photos,signature,async uri=>{
  events.push(uri);
  controller.abort();
  return signature;
 },controller.signal,(_done,_total,matches)=>{events.push(matches[0]?.product.id??'empty');},new Map([['storage://ready',restored!]]));
 a.deepEqual(events,['ready','storage://slow']);
 a.equal(result.matches[0]?.product.id,'ready');
});
test('экспорт XLSX записывает выбранную цену числом и встраивает фото',async()=>{
 const {default:ExcelJS}=await import('exceljs');
 const p={...fixture().products[0],name:'=Название',article:'скрытый артикул',dealerPrice:7654,photoUri:'photo'};
 const photo={data:'data:image/jpeg;base64,YWJj',width:40,height:20};
 const photos=await prepareCatalogPhotos([p],true,async()=>photo,()=>{});
 const noPhotos=await prepareCatalogPhotos([p],false,async()=>{throw Error('Фото не должно загружаться');},()=>{});
 a.equal(noPhotos.size,0);
 const workbook=new ExcelJS.Workbook();
 await workbook.xlsx.load((await catalogExcel([p],{includePhotos:true,price:'dealer'},photos)).buffer);
 const sheet=workbook.worksheets[0];
 a.deepEqual(sheet.getRow(1).values,[,'Фото','Название','Дилерская цена, сом']);
 a.equal(sheet.getCell('B2').value,'=Название');
 a.equal(sheet.getCell('B2').font.bold,true);
 a.equal(sheet.getCell('C2').value,76.54);
 a.equal(sheet.getImages().length,1);
 const minimal=new ExcelJS.Workbook();
 await minimal.xlsx.load((await catalogExcel([p],{includePhotos:false,price:'none'},photos)).buffer);
 a.equal(minimal.worksheets[0].columnCount,1);
 a.equal(minimal.worksheets[0].getImages().length,0);
});
test('10 000 - 3 000 - 2 000 = 5 000 без повторной выручки',()=>{let s=apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],paid:300000,contactId:'c',due:'2026-10-01'},'sale',at);s=apply(s,{type:'payment',debtId:'sale-debt',amount:200000},'pay',at);a.equal(totals(s).receivable,500000);a.equal(totals(s).revenue,1000000);a.equal(totals(s).cash,500000);});
test('идемпотентная продажа',()=>{const c={type:'sale' as const,lines:[{productId:'p',qty:1}],paid:1000000,contactId:'',customerName:'Клиент',due:''};let s=apply(fixture(),c,'same',at);a.equal(apply(s,c,'same',at),s);});
test('нет отрицательного склада и мутации при ошибке',()=>{let s=fixture();a.throws(()=>apply(s,{type:'sale',lines:[{productId:'p',qty:3}],paid:0,contactId:'c',due:'2026-10-01'},'x',at));a.equal(s.products[0].stock,2);});
test('повторные строки агрегируются',()=>{a.throws(()=>apply(fixture(),{type:'sale',lines:[{productId:'p',qty:2},{productId:'p',qty:1}],paid:0,contactId:'c',due:'2026-10-01'},'x',at));});
test('продажа в долг может быть без контакта, но с именем покупателя для чека',()=>{
 const s=apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],paid:0,contactId:'',customerName:'Алишер',due:'2026-10-01'},'x',at);
 a.equal(totals(s).receivable,1000000);
 a.equal(s.debts[0].customerName,'Алишер');
 a.equal(s.debts[0].contactId,'');
});
test('выбранный несуществующий контакт в продаже отклоняется',()=>a.throws(()=>apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],paid:0,contactId:'missing',due:'2026-10-01'},'x',at)));
test('невалидная дата отклоняется',()=>a.throws(()=>apply(fixture(),{type:'debt',contactId:'c',side:'receivable',amount:100,due:'2026-02-30'},'x',at)));
test('долг создаётся по имени без предварительного контакта и сохраняет время',()=>{
 const s=apply(fixture(),{type:'debt',contactId:'',customerName:'Азамат',side:'receivable',amount:125000,due:'2026-10-01',dueTime:'14:30'},'debt-by-name',at);
 a.equal(s.debts[0].contactId,'');a.equal(s.debts[0].customerName,'Азамат');a.equal(s.debts[0].dueTime,'14:30');a.equal(totals(s).receivable,125000);
 a.throws(()=>apply(fixture(),{type:'debt',contactId:'',side:'receivable',amount:100,due:'2026-10-01',dueTime:'25:00'},'bad-time',at));
});
test('закупка создаёт кредиторскую задолженность и среднюю стоимость',()=>{let s=apply(fixture(),{type:'purchase',productId:'p',qty:2,cost:600000,paid:200000,contactId:'c',due:'2026-10-01'},'x',at);a.equal(totals(s).payable,1000000);a.equal(s.products[0].cost,500000);a.equal(totals(s).expense,0);});
test('оплата поставщику уменьшает деньги, не прибыль',()=>{let s=apply(fixture(),{type:'debt',contactId:'c',side:'payable',amount:1000,due:'2026-10-01'},'d',at);s=apply(s,{type:'payment',debtId:'d-debt',amount:500},'p',at);a.equal(totals(s).cash,-500);a.equal(totals(s).profit,0);});
test('переплата блокируется',()=>{let s=apply(fixture(),{type:'debt',contactId:'c',side:'receivable',amount:100,due:'2026-10-01'},'d',at);a.throws(()=>apply(s,{type:'payment',debtId:'d-debt',amount:101},'p',at));});
test('суммы точны в тыйынах',()=>{a.equal(money('123,45'),12345);a.equal(money('0.01'),1);for(const s of ['-1','1.234','Infinity','1e5',''])a.throws(()=>money(s));});
test('товары с одним кодом имеют отдельные цены, остатки и продажи',()=>{
 let s=fixture();
 s=apply(s,{type:'product',product:{...s.products[0],id:'new',name:'Другой товар',price:25000,cost:12000,stock:4}},'add-duplicate',at);
 a.equal(s.products[0].code,s.products[1].code);
 s=apply(s,{type:'sale',lines:[{productId:'new',qty:1}],paid:25000,contactId:'',customerName:'Клиент',due:'2026-10-01'},'sale-duplicate',at);
 a.equal(s.products[0].stock,2);a.equal(s.products[1].stock,3);
 a.equal(s.movements[0].lines?.[0].productId,'new');a.equal(s.movements[0].cogs,12000);
});
test('товар создаётся сразу с указанным количеством и двумя ценами',()=>{
 const product={id:'new',name:'Новый товар',code:'',category:'Тест',price:25000,cost:15000,stock:12,minimum:3,unit:'шт.'};
 const s=apply(empty(),{type:'product',product},'new-product',at);
 a.equal(s.products[0].stock,12);a.equal(s.products[0].price,25000);a.equal(s.products[0].cost,15000);
});
test('администратор может изменить все параметры товара',()=>{
 const before=fixture(),old=before.products[0];
 const updated={...old,name:'  Новое имя  ',code:' NEW-CODE ',category:'  Новая категория ',price:1200000,cost:500000,stock:25,minimum:4,unit:' уп. ',photoUri:'https://example.com/product.jpg'};
 const s=apply(before,{type:'productUpdate',product:updated},'edit-product',at);
 a.deepEqual(s.products[0],{...updated,name:'Новое имя',code:'NEW-CODE',category:'Новая категория',unit:'уп.',receivedCost:12300000});
 a.throws(()=>apply(s,{type:'productUpdate',product:{...updated,id:'missing'}},'missing-edit',at));
});
test('убранный товар нельзя продать, возврат в каталог сохраняет карточку',t=>{
 t.mock.method(Date,'now',()=>Date.parse(at));
 let s=apply(fixture(),{type:'productArchive',productId:'p',archived:true},'archive-product',at);
 a.equal(s.products[0].stock,2);a.equal(s.products[0].archived,true);
 a.throws(()=>apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:0,contactId:'',customerName:'Клиент',due:'2026-10-01'},'archived-sale',at));
 s=apply(s,{type:'productArchive',productId:'p',archived:false},'restore-product',at);a.equal(s.products[0].archived,false);
});
test('товар помещается в корзину с датой и восстановление ограничено 30 днями',t=>{
 t.mock.method(Date,'now',()=>Date.parse(at));
 let s=apply(fixture(),{type:'productArchive',productId:'p',archived:true},'trash-product',at);
 a.equal(s.products[0].archivedAt,at);
 s=apply(s,{type:'productArchive',productId:'p',archived:false},'restore-product-30d',at);
 a.equal(s.products[0].archived,false);a.equal(s.products[0].archivedAt,undefined);
 const expired=fixture();expired.products[0].archived=true;expired.products[0].archivedAt='2026-08-01T10:00:00.000Z';
 a.throws(()=>apply(expired,{type:'productArchive',productId:'p',archived:false},'restore-expired',at),/Срок хранения/);
});
test('скидка уменьшает сумму продажи и долг, а оплату сверх итога блокирует',()=>{
 const s=apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],discount:125000,paid:875000,contactId:'',customerName:'Клиент',due:'2026-10-01'},'sale-discount',at);
 a.equal(s.movements[0].revenue,875000);a.equal(s.movements[0].discount,125000);a.equal(totals(s).receivable,0);a.equal(s.products[0].stock,1);
 a.throws(()=>apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],discount:100000,paid:1000000,contactId:'',customerName:'Клиент',due:'2026-10-01'},'over-discount-payment',at));
 a.throws(()=>apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],discount:1000000,paid:0,contactId:'',customerName:'Клиент',due:'2026-10-01'},'full-discount',at));
});
test('процент скидки точно переводится в сумму',()=>{
 a.equal(discountAmount(1000000,'7.5'),75000);a.equal(discountAmount(12345,'10'),1235);a.throws(()=>discountAmount(10000,'100.01'));
});
test('стоимость остатка считается по продажной цене без товаров в корзине',()=>{
 const s=fixture(),p=s.products[0];
 s.products.push({...p,id:'other',price:12500,cost:5000,stock:3},{...p,id:'zero',stock:0},{...p,id:'archived',stock:10,archived:true});
 a.equal(totals(s).stockValue,2037500);
 a.equal(totals(s,'2099-01-01').stockValue,2037500);
 a.equal(totals(empty()).stockValue,0);
 const sold=apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:p.price,contactId:'',customerName:'Клиент',due:'2026-10-01'},'stock-value-sale',at);
 a.equal(totals(sold).stockValue,1037500);
});
test('отчётные периоды считаются по последним 7 дням и текущему месяцу',()=>{
 a.equal(periodStart('week','2026-09-27'),'2026-09-21');a.equal(periodStart('month','2026-09-27'),'2026-09-01');
});
test('демоданные рассчитываются',()=>{const s=sample();a.equal(s.products.length,3);a.equal(totals(s).receivable,555000);});
test('несколько товаров без кода и с одинаковым кодом сохраняются после trim',()=>{
 let s=fixture();const product={...s.products[0],stock:0};
 s=apply(s,{type:'product',product:{...product,id:'no-code-1',name:'Без кода 1',code:''}},'add-1',at);
 s=apply(s,{type:'product',product:{...product,id:'no-code-2',name:'Без кода 2',code:'   '}},'add-2',at);
 a.equal(s.products.at(-1)?.code,'');a.equal(s.products.at(-2)?.code,'');
 s=apply(s,{type:'product',product:{...product,id:'qr-1',code:' NEW-QR '}},'add-3',at);
 a.equal(s.products.at(-1)?.code,'NEW-QR');
 s=apply(s,{type:'product',product:{...product,id:'qr-2',code:'NEW-QR'}},'add-4',at);
 a.equal(s.products.at(-1)?.code,'NEW-QR');
 a.throws(()=>apply(s,{type:'product',product:{...product,id:'qr-3',code:'x'.repeat(513)}},'add-5',at));
});
test('фото сохраняется в снимке и заменяется без изменения учёта',()=>{
 const before=fixture();
 let s=apply(before,{type:'productPhoto',productId:'p',photoUri:'file:///photos/one.jpg'},'photo-1',at);
 s=JSON.parse(JSON.stringify(s));a.equal(s.products[0].photoUri,'file:///photos/one.jpg');
 s=apply(s,{type:'productPhoto',productId:'p',photoUri:'file:///photos/two.jpg'},'photo-2',at);
 a.equal(s.products[0].photoUri,'file:///photos/two.jpg');a.deepEqual(totals(s),totals(before));a.equal(s.products[0].stock,before.products[0].stock);a.deepEqual(s.movements,before.movements);
 const duplicate=apply(s,{type:'productPhoto',productId:'p'},'photo-2',at);a.equal(duplicate,s);
 s=apply(s,{type:'productPhoto',productId:'p'},'photo-3',at);a.equal(s.products[0].photoUri,undefined);
 a.throws(()=>apply(s,{type:'productPhoto',productId:'missing',photoUri:'file:///photos/x.jpg'},'missing',at));
});
test('документ A4 отражает оплату, долг и необязательное имя',()=>{
 let s=fixture();
 s=apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:300000,contactId:'',customerName:'Покупатель A',due:'2026-10-01'},'sale-a4',at);
 let r=saleReceipt(s,'sale-a4','2026-09-21T10:00:00Z');
 a.equal(r.number,'ПР-000001');a.equal(r.customerName,'Покупатель A');a.equal(r.status,'Частично оплачено');a.equal(r.remaining,700000);
 s=apply(s,{type:'payment',debtId:'sale-a4-debt',amount:700000},'pay-a4',at);
 r=saleReceipt(s,'sale-a4','2026-09-21T10:00:00Z');
 a.equal(r.status,'Оплачено');a.equal(r.paid,1000000);a.equal(r.remaining,0);
});
test('A4 печатает только итог и полученную сумму при частичной оплате со скидкой',()=>{
 let s=apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],discount:125000,discountPercent:1250,paid:500000,paymentMethod:'transfer',contactId:'c',due:'2026-10-01'},'sale-receipt-discount',at);
 s=apply(s,{type:'payment',debtId:'sale-receipt-discount-debt',amount:50000},'sale-receipt-payment',at);
 const r=saleReceipt(s,'sale-receipt-discount');
 a.equal(r.subtotal,1000000);a.equal(r.discount,125000);a.equal(r.total,875000);a.equal(r.remaining,325000);
 const html=receiptHTML(r);
 a.match(html,/Итого<\/td><td class="num">8[\u00a0\u202f]750,00 сом/);
 a.match(html,/Получено<\/td><td class="num">5[\u00a0\u202f]500,00 сом/);
 a.doesNotMatch(html,/Скидка|Сумма товаров|Долг по|Общий долг|Оплатить до|В долг|Частичная оплата|Наличные:|Перевод:|Погашено позже/);
 const summary=html.split('class="summary"')[1].split('</table>')[0];
 a.deepEqual(Array.from(summary.matchAll(/<td>([^<]+)<\/td>/g),row=>row[1]),['Итого','Получено']);
});

test('A4 показывает владельца и сохраняет логин автора продажи',()=>{
 const s=apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],paid:1000000,contactId:'',customerName:'Клиент',due:'',sellerLogin:'admin_<name>&',sellerEmail:'other@example.com'},'sale-admin-login',at);
 const receipt=saleReceipt(s,'sale-admin-login');
 a.equal(receipt.sellerLogin,'admin_<name>&');
 const html=receiptHTML(receipt);
 a.match(html,/Администратор: Mobipart/);
 a.doesNotMatch(html,/other@example.com|admin_<name>/);
 const legacy=saleReceipt({...s,movements:s.movements.map(m=>({...m,sellerLogin:undefined,sellerEmail:'admin_old@example.com'}))},'sale-admin-login');
 a.match(receiptHTML(legacy),/Администратор: Mobipart<br>/);
 const missing=saleReceipt({...s,movements:s.movements.map(m=>({...m,sellerLogin:undefined,sellerEmail:undefined}))},'sale-admin-login');
 a.match(receiptHTML(missing),/Администратор: Mobipart<br>/);
});
test('документ хранит снимок названия, цены и единицы измерения продажи',()=>{
 let s=fixture();s.products[0].unit='уп.';
 s=apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:1000000,contactId:'',customerName:'Клиент',due:'2026-10-01'},'sale-snapshot',at);
 s.products[0].name='Новое имя';s.products[0].price=1;s.products[0].unit='шт.';
 const r=saleReceipt(s,'sale-snapshot');
 a.equal(r.lines[0].name,'Товар');a.equal(r.lines[0].price,1000000);a.equal(r.lines[0].unit,'уп.');
});
test('HTML чека экранирует пользовательские значения и содержит нужные колонки',()=>{
 let s=fixture();s.name='Магазин <script>';s.products[0].name='Кабель & чек';
 s=apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:0,contactId:'',customerName:'<Иван>',due:'2026-10-01'},'sale-html',at);
 const html=receiptHTML(saleReceipt(s,'sale-html'));
 for(const text of ['№','Название','Кол-во','Ед. изм.','Цена, сом','Сумма, сом','Итого'])a.match(html,new RegExp(text.replace('.','\\.')));
 a.match(html,/Магазин &lt;script&gt;/);a.match(html,/&lt;Иван&gt;/);a.match(html,/Кабель &amp; чек/);
 a.doesNotMatch(html,/<Иван>/);
});

test('A4 разделяет наличные и перевод при последующем погашении долга',()=>{
 let s=fixture();s=apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:300000,paymentMethod:'cash',contactId:'',customerName:'Клиент',due:'2026-10-01'},'mixed-pay',at);
 s=apply(s,{type:'payment',debtId:'mixed-pay-debt',amount:200000,paymentMethod:'transfer'},'mixed-pay-2',at);
 const r=saleReceipt(s,'mixed-pay');a.equal(r.cashPaid,300000);a.equal(r.transferPaid,200000);a.equal(r.paid,500000);a.equal(r.remaining,500000);
});
test('A4 продажи полностью в долг не показывает полученную оплату',()=>{
 const s=apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],paid:0,paymentMethod:'transfer',contactId:'',customerName:'Клиент',due:'2026-10-01'},'unpaid',at);
 const r=saleReceipt(s,'unpaid');a.equal(r.cashPaid,0);a.equal(r.transferPaid,0);a.equal(r.status,'В долг');
});

test('администратор аннулирует документ, возвращает товар и убирает продажу из итогов',()=>{
 let s=apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],paid:1000000,contactId:'',customerName:'Клиент',due:'2026-10-01'},'void-sale',at);
 a.equal(s.products[0].stock,1);s=apply(s,{type:'saleVoid',saleId:'void-sale'},'void-command',at);
 a.equal(s.products[0].stock,2);a.equal(s.movements.find(m=>m.id==='void-sale')?.voided,true);a.equal(totals(s).revenue,0);a.throws(()=>saleReceipt(s,'void-sale'));
});
test('документ с погашением долга нельзя аннулировать',()=>{
 let s=apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],paid:0,contactId:'',customerName:'Клиент',due:'2026-10-01'},'debt-sale',at);
 s=apply(s,{type:'payment',debtId:'debt-sale-debt',amount:100},'debt-payment',at);
 a.throws(()=>apply(s,{type:'saleVoid',saleId:'debt-sale'},'bad-void',at));
});

test('реквизиты скрыты в A4 и экранируются на чеке термопринтера',()=>{
 const before=fixture();
 const s=apply(before,{type:'receiptDetails',address:'ул. Мира <12>',instagram:'shop&more',expected:{address:'',instagram:''}},'details',at);
 const sold=apply(s,{type:'sale',lines:[{productId:'p',qty:1}],paid:1000000,contactId:'',customerName:'Клиент',due:''},'details-sale',at);
 const html=receiptHTML(saleReceipt(sold,'details-sale'));
 a.doesNotMatch(html,/ул\. Мира|shop&amp;more|Телефон:|Instagram:/);
 const thermal=thermalReceiptHTML(saleReceipt(sold,'details-sale'),80);
 a.match(thermal,/Адрес: ул\. Мира &lt;12&gt;/);a.match(thermal,/Instagram: shop&amp;more/);
 a.doesNotMatch(html,/sp_premium|Кара-суу/);
 a.throws(()=>apply(s,{type:'receiptDetails',address:'x',instagram:'',expected:{address:'',instagram:''}},'stale',at),/изменились/);
});

test('чек для термопринтера сохраняет суммы и безопасно выводит названия',()=>{
 const sold=apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],paid:300000,contactId:'',customerName:'<покупатель>',due:'2026-10-01'},'thermal-sale',at);
 const receipt=saleReceipt(sold,'thermal-sale','2026-09-21T10:00:00Z');
 for(const width of [58,80] as const){const html=thermalReceiptHTML(receipt,width);a.match(html,new RegExp('width:'+width+'mm'));a.match(html,/&lt;покупатель&gt;/);a.doesNotMatch(html,/<покупатель>/);a.match(html,/Итого/);a.match(html,/Остаток долга/);a.match(html,width===58?/7[\u00a0\u202f]000,00 сом/:/7[\u00a0\u202f]000,00/);if(width===80){a.doesNotMatch(html,/[0-9] сом/);a.match(html,/<div class="item-name">Товар<\/div><div class="item-detail">1 шт\. × 10[\u00a0\u202f]000,00 = 10[\u00a0\u202f]000,00<\/div>/);a.match(html,/Добро пожаловать!/);a.match(html,/Спасибо за покупку!/);}}
 a.match(receiptHTML(receipt),/@page\{size:A4/);
 a.doesNotMatch(receiptHTML(receipt),/0773021111, 0553024111/);
 a.match(thermalReceiptHTML(receipt,58),/0773021111, 0553024111/);
});

test('итог накладной выравнивается справа и сохраняет сумму',()=>{
 const sold=apply(fixture(),{type:'sale',lines:[{productId:'p',qty:1}],paid:300000,contactId:'',customerName:'Клиент',due:'2026-10-01'},'invoice-layout',at);
 const receipt=saleReceipt(sold,'invoice-layout','2026-09-21T10:00:00Z');
 receipt.stockDocument={title:'Номенклатурная накладная',party:'Поставщик',showAmounts:true};
 const html=receiptHTML(receipt);
 a.match(html,/\.stock-total\{text-align:right\}/);
 a.match(html,/Цена за шт\., сом/);a.match(html,/<td class="num">10[\u00a0\u202f]000,00<\/td>/);
 a.match(html,/<p class="stock-total"><strong>Итого: 10[\u00a0\u202f]000,00 сом<\/strong><\/p>/);
});

test('для полной оплаты, долга и правки продажи требуется покупатель',()=>{
 const initial=fixture();
 const full={type:'sale' as const,lines:[{productId:'p',qty:1}],paid:1000000,contactId:'',due:'2026-10-01'};
 for(const paid of [0,1000000]){
  a.throws(()=>apply(initial,{...full,paid,customerName:'  \t  '},'missing-buyer',at),/укажите имя покупателя/);
 }
 a.equal(initial.products[0].stock,2);
 const sold=apply(initial,{...full,customerName:'  Али  '},'named-sale',at);
 const sale=sold.movements.find(m=>m.id==='named-sale')!;
 a.equal(sale.customerName,'Али');
 a.throws(()=>apply(sold,{type:'saleUpdate',saleId:sale.id,expectedMovement:sale,sale:full},'edit-without-buyer',at),/укажите имя покупателя/);
 a.equal(sold.products[0].stock,1);
 const linked=apply(initial,{...full,contactId:'c',customerName:''},'linked-sale',at);
 a.equal(linked.movements.find(m=>m.id==='linked-sale')?.customerName,initial.contacts.find(c=>c.id==='c')?.name);
});
test('категории расходов сохраняются, обновляются и удаляются без изменения записанных расходов',()=>{
 const state=apply(empty(),{type:'expense',category:'Бензин',amount:20000,note:'',date:'2026-09-20'},'expense-old',at);
 const names=expenseCategoryNames(state);
 a.ok(names.includes('Зарплата')&&names.includes('Обед')&&names.includes('Бензин'));
 const add={type:'expenseCategories',expected:null,categories:[...names,'Доставка']} as const;
 const added=apply(state,{...add,categories:[...add.categories]},'expense-category-add',at);
 a.ok(expenseCategoryNames(added).includes('Доставка'));
 const renamed=apply(added,{type:'expenseCategories',expected:expenseCategoryNames(added),
  categories:expenseCategoryNames(added).map(name=>name==='Бензин'?'Топливо':name)},'expense-category-rename',at);
 a.ok(expenseCategoryNames(renamed).includes('Топливо'));
 const cleared=apply(renamed,{type:'expenseCategories',expected:expenseCategoryNames(renamed),categories:[]},'expense-category-delete',at);
 a.deepEqual(expenseCategoryNames(cleared),[]);
 a.deepEqual(cleared.movements,state.movements);
 a.equal(storeReport(cleared,'','2026-09-20').expenses,20000);
 a.throws(()=>apply(added,{...add,categories:['Курьер']},'stale-category-edit',at),/изменились/);
 a.throws(()=>apply(state,{...add,categories:['Обед','обед']},'duplicate-category',at),/уже есть/);
});
