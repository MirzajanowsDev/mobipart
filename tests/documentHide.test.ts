import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apply,empty,storeReport} from '../src/domain.ts';
const at='2026-11-16T10:00:00Z';
test('скрытие документа сохраняет продажу, склад, долг и отчёт',()=>{
 let s=apply(empty(),{type:'product',product:{id:'p',name:'Экран',price:10000,cost:5000,stock:3,minimum:0,category:'',code:''}},'product',at);
 s=apply(s,{type:'sale',lines:[{productId:'p',qty:2}],paid:5000,contactId:'',customerName:'Клиент',due:'2026-12-01'},'sale',at);
 const hidden=apply(s,{type:'documentHide',movementId:'sale'},'hide',at);
 assert.equal(hidden.movements.find(m=>m.id==='sale')?.documentHidden,true);
 assert.equal(hidden.products[0].stock,s.products[0].stock);assert.deepEqual(hidden.debts,JSON.parse(JSON.stringify(s.debts)));assert.deepEqual(storeReport(hidden),storeReport(s));
 assert.throws(()=>apply(s,{type:'documentHide',movementId:'missing'},'bad',at),/не найден/);
});
