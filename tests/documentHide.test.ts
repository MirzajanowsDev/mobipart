import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apply,empty,storeReport,type Movement} from '../src/domain.ts';
import {filterDocuments} from '../src/documentList.ts';
import {hasSaleDocument,movementDocumentNumber,saleReceipt,stockReceipt} from '../src/receipt.ts';
const at='2026-11-16T10:00:00Z';
test('скрытие документа сохраняет продажу, склад, долг и отчёт',()=>{
 let s=apply(empty(),{type:'product',product:{id:'p',name:'Экран',price:10000,cost:5000,stock:3,minimum:0,category:'',code:''}},'product',at);
 s=apply(s,{type:'sale',lines:[{productId:'p',qty:2}],paid:5000,contactId:'',customerName:'Клиент',due:'2026-12-01'},'sale',at);
 const hidden=apply(s,{type:'documentHide',movementId:'sale'},'hide',at);
 assert.equal(hidden.movements.find(m=>m.id==='sale')?.documentHidden,true);
 assert.equal(hasSaleDocument(hidden.movements.find(m=>m.id==='sale')!),false);
 assert.throws(()=>saleReceipt(hidden,'sale'),/Документ в корзине/);
 assert.equal(hidden.products[0].stock,s.products[0].stock);assert.deepEqual(hidden.debts,JSON.parse(JSON.stringify(s.debts)));assert.deepEqual(storeReport(hidden),storeReport(s));
 const restored=apply(hidden,{type:'documentRestore',movementId:'sale'},'restore',at);
 assert.equal(hasSaleDocument(restored.movements.find(m=>m.id==='sale')!),true);
 assert.deepEqual(saleReceipt(restored,'sale',at),saleReceipt(s,'sale',at));
 assert.deepEqual(restored.debts,JSON.parse(JSON.stringify(s.debts)));
 assert.deepEqual(restored.products,JSON.parse(JSON.stringify(s.products)));
 assert.deepEqual(storeReport(restored),storeReport(s));
 assert.throws(()=>apply(s,{type:'documentHide',movementId:'missing'},'bad',at),/не найден/);
 assert.throws(()=>apply(s,{type:'documentRestore',movementId:'missing'},'bad',at),/не найден/);
});

test('архивная накладная сохраняет номер для восстановления и блокирует предпросмотр',()=>{
 const s=empty();
 const invoice:Movement={id:'invoice',kind:'purchase',stockDocument:'supplierReceipt',documentNumber:'НК-000021',
  title:'Приёмка',at,category:'Приёмка',cash:0,revenue:0,cogs:0,expense:0};
 s.movements=[invoice];
 const hidden=apply(s,{type:'documentHide',movementId:invoice.id},'hide',at);
 assert.equal(movementDocumentNumber(hidden.movements[0]),invoice.documentNumber);
 assert.throws(()=>stockReceipt(hidden,hidden.movements[0]),/Документ в корзине/);
 const restored=apply(hidden,{type:'documentRestore',movementId:invoice.id},'restore',at);
 assert.deepEqual(stockReceipt(restored,restored.movements[0]),stockReceipt(s,invoice));
});
test('даты документов совпадают с календарём Бишкек и сочетаются с поиском и видом документа',()=>{
 const movement=(id:string,at:string,extra:Partial<Movement>={}):Movement=>({
  id,at,kind:'sale',title:'Продажа',category:'Продажи',cash:0,revenue:100,cogs:0,expense:0,...extra,
 });
 const movements=[
  movement('before','2026-12-07T17:59:59Z',{documentNumber:'ДЛ-000001',customerName:'Али'}),
  movement('first','2026-12-07T18:00:00Z',{documentNumber:'ДЛ-000002',customerName:'Али'}),
  movement('return','2026-12-08T07:00:00Z',{kind:'return'}),
  movement('paid','2026-12-08T08:00:00Z',{documentNumber:'ПР-000021',customerName:'Али',cash:100}),
  movement('last','2026-12-08T17:59:59Z',{documentNumber:'ПР-000003',customerName:'Али',debtId:'balance'}),
  movement('trash','2026-12-08T10:00:00Z',{documentNumber:'ДЛ-000004',documentHidden:true}),
  movement('after','2026-12-08T18:00:00Z',{documentNumber:'ДЛ-000005',customerName:'Али'}),
 ];
 const options={tab:'sale' as const,query:'али',range:{since:'2026-12-08',until:'2026-12-08'},admin:true};
 assert.deepEqual(filterDocuments(movements,options).map(m=>m.id),['last','paid','first']);
 assert.deepEqual(filterDocuments(movements,{...options,range:null}).map(m=>m.id),['after','last','paid','first','before']);
 assert.deepEqual(filterDocuments(movements,{...options,tab:'trash',query:'дл-000004'}).map(m=>m.id),['trash']);
 assert.deepEqual(filterDocuments(movements,{...options,tab:'trash',query:'',admin:false}),[]);
});
test('оплаченные продажи и продажи в долг используют следующий номер ПР',()=>{
 let s=apply(empty(),{type:'product',product:{id:'p',name:'Экран',price:10000,cost:5000,stock:3,minimum:0,category:'',code:''}},'product',at);
 const create={type:'sale' as const,lines:[{productId:'p',qty:1}],contactId:'',customerName:'Клиент',due:'2026-12-01'};
 s=apply(s,{...create,paid:10000},'cash-sale',at);
 s.movements.find(m=>m.id==='cash-sale')!.documentNumber='ПР-000042';
 s=apply(s,{...create,paid:5000},'debt-sale',at);
 s=apply(s,{...create,paid:10000},'next-sale',at);
 assert.deepEqual(s.movements.filter(m=>m.kind==='sale').map(m=>m.documentNumber),['ПР-000042','ПР-000043','ПР-000044']);
 assert.equal(s.debts[0].source,'ПР-000043');
});