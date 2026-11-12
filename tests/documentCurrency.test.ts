import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apply,empty} from '../src/domain.ts';
import {saleReceipt,receiptHTML,thermalReceiptHTML,documentMoney} from '../src/receipt.ts';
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
