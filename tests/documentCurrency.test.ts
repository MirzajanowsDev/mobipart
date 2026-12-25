import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apply,empty} from '../src/domain.ts';
import {saleReceipt,stockReceipt,receiptHTML,thermalReceiptHTML,documentMoney,receiptInCurrency,saleDocumentTitle} from '../src/receipt.ts';
const at='2026-11-12T10:00:00Z';
function sell(){let s=empty();s=apply(s,{type:'product',product:{id:'p',name:'Экран',price:88000,cost:50000,stock:3,minimum:0,code:'',category:''}},'p',at);return apply(s,{type:'sale',documentCurrency:{currency:'USD',dollarRate:8800},lines:[{productId:'p',qty:1}],paid:44000,contactId:'',customerName:'Клиент',due:'2026-12-01'},'sale',at);}
test('USD чек фиксирует курс продажи, а долг учитывается в сомах',()=>{
 const s=sell();assert.equal(s.debts[0].total,44000);s.dollarRate=9900;
 const receipt=saleReceipt(s,'sale');assert.deepEqual(receipt.documentCurrency,{currency:'USD',dollarRate:8800});
 assert.equal(documentMoney(receipt.documentCurrency).format(receipt.total),'10,00 USD');
 for(const html of [receiptHTML(receipt),thermalReceiptHTML(receipt,58),thermalReceiptHTML(receipt,80)]) {assert.match(html,/USD/);assert.match(html,/10,00/);}
});
test('старый документ без валюты остаётся в сомах',()=>{
 const s=sell();delete s.movements.find(x=>x.id==='sale')!.documentCurrency;
 const receipt=saleReceipt(s,'sale');assert.equal(documentMoney(receipt.documentCurrency).format(receipt.total),'880,00 сом');
});
test('редактирование продажи сохраняет первоначальную валюту и курс',()=>{
 let s=sell();const old=s.movements.find(x=>x.id==='sale')!;
 s=apply(s,{type:'saleUpdate',saleId:'sale',expectedMovement:old,sale:{type:'sale',documentCurrency:{currency:'KGS'},lines:[{productId:'p',qty:1}],paid:44000,contactId:'',customerName:'Клиент',due:'2026-12-01'}},'edit',at);
 assert.deepEqual(s.movements.find(x=>x.id==='sale')!.documentCurrency,{currency:'USD',dollarRate:8800});
});

test('чек в выбранной валюте использует исторический курс и не меняет долг',()=>{
 let s=empty();s.dollarRate=8800;s=apply(s,{type:'product',product:{id:'x',name:'Экран',price:88000,cost:40000,stock:2,minimum:0,category:'',code:''}},'p2',at);
 s=apply(s,{type:'sale',documentCurrency:{currency:'KGS'},lines:[{productId:'x',qty:1}],paid:44000,customerName:'Клиент',contactId:'',due:'2026-12-01'},'saved',at);s.dollarRate=10000;
 const original=saleReceipt(s,'saved'),usd=receiptInCurrency(original,'USD'),kgs=receiptInCurrency(original,'KGS');
 assert.equal(original.rateAtOperation,8800);assert.equal(documentMoney(usd.documentCurrency).format(usd.total),'10,00 USD');assert.equal(documentMoney(kgs.documentCurrency).format(kgs.total),'880,00 сом');assert.equal(s.debts[0].total,44000);
 for(const html of [receiptHTML(usd),thermalReceiptHTML(usd,58),thermalReceiptHTML(usd,80)])assert.match(html,/10,00/);
 const old={...original,rateAtOperation:undefined,documentCurrency:{currency:'KGS'} as const};const fallback=receiptInCurrency(old,'USD');assert.match(fallback.currencyNotice!,/Исторический курс не сохранён/);assert.equal(documentMoney(fallback.documentCurrency).format(fallback.total),'880,00 сом');assert.match(receiptHTML(fallback),/Исторический курс не сохранён/);
});

test('новая продажа в долг получает номер ПР и называется товарным чеком',()=>{assert.equal(saleDocumentTitle('ДЛ-000001'),'Товарный чек');const receipt=saleReceipt(sell(),'sale');assert.match(receipt.number,/^ПР-/);for(const html of [receiptHTML(receipt),thermalReceiptHTML(receipt,80)]){assert.match(html,/Товарный чек/);assert.doesNotMatch(html,/Долговой документ/);}});

test('thermal receipts show saved buyer phone and A4 shows buyer name only',()=>{
 const s=sell(),sale=s.movements.find(item=>item.id==='sale')!;
 sale.contactId='buyer';sale.customerPhone='+996700111222';
 s.contacts.push({id:'buyer',name:'Клиент',phone:'+996700333444',note:''});
 const receipt=saleReceipt(s,'sale');
 assert.match(receiptHTML(receipt),/Покупатель: Клиент/);
 assert.doesNotMatch(receiptHTML(receipt),/\+996700111222/);
 for(const html of [thermalReceiptHTML(receipt,58),thermalReceiptHTML(receipt,80)]){
  assert.match(html,/Покупатель: Клиент · \+996700111222/);
 }
 delete sale.customerPhone;
 assert.equal(saleReceipt(s,'sale').customerPhone,'+996700333444');
});

test('transfer receipts print the agreed price while legacy receipts omit prices',()=>{
 const store=empty();
 const movement={
  id:'transfer',at,kind:'purchase' as const,title:'Передача в Ош',stockDocument:'branchTransferSend' as const,
  cash:0,revenue:0,cogs:0,expense:0,category:'Межфилиальная передача',
  lines:[{productId:'p',name:'Экран',qty:2,price:50000,cost:50000}],
 };
 const legacy=stockReceipt(store,movement);
 assert.equal(legacy.stockDocument?.showAmounts,false);
 const priced=stockReceipt(store,{...movement,lines:[{...movement.lines[0],transferUnitPrice:65000,transferPriceTier:'dealer'}]});
 assert.equal(priced.total,130000);
 assert.equal(priced.lines[0].cost,50000);
 assert.equal(priced.stockDocument?.showAmounts,true);
 assert.match(receiptHTML(priced),/Цена за шт\./);
 const accepted=stockReceipt(store,{...movement,stockDocument:'branchTransferAccept',lines:[
  {...movement.lines[0],transferUnitPrice:47000,transferPriceTier:'cost'},
 ]});
 assert.equal(accepted.total,94000);
 assert.equal(accepted.lines[0].transferPriceTier,'cost');
 assert.equal(accepted.lines[0].cost,50000);
});
