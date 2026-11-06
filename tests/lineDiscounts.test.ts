import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apply,empty,lineTotal,saleReturnQuote,totals,type Store,type Movement} from '../src/domain.ts';
import {saleReceipt,receiptHTML} from '../src/receipt.ts';
const at='2026-10-18T10:00:00Z';
function fixture(){let s=empty();for(const [id,price,stock] of [['a',10001,3],['b',10000,2]] as const)s=apply(s,{type:'product',product:{id,name:id,price,cost:4000,stock,minimum:0,code:'',category:''}},id,at);return s;}
function sell(paid=30003){return apply(fixture(),{type:'sale',lines:[{productId:'a',qty:3,discountPercent:3333},{productId:'b',qty:1,discountPercent:0}],paid,contactId:'',customerName:'Клиент',due:'2026-10-20'},'sale',at);}
function returned(s:Store,id:string,productId:string,qty:number){const sale=s.movements.find(m=>m.id==='sale')!;return apply(s,{type:'saleReturn',saleId:'sale',expectedMovement:sale,expectedDebt:s.debts.find(d=>d.id===sale.debtId),lines:[{productId,qty}],paymentMethod:'cash'},id,at);}
test('selective discount applies only to the chosen product and is stored in its receipt row',()=>{
 const s=sell(),sale=s.movements.find(m=>m.id==='sale')!;
 assert.equal(sale.revenue,30003);assert.equal(sale.discount,10000);assert.equal(lineTotal(sale.lines![0]),20003);assert.equal(lineTotal(sale.lines![1]),10000);assert.equal(totals(s).profit,14003);
 const r=saleReceipt(s,'sale');assert.equal(r.total,30003);assert.equal(r.discount,10000);
 const html=receiptHTML(r);assert.match(html,/Скидка/);assert.match(html,/33,33/);assert.match(html,/200,03/);
 assert.match(receiptHTML(r,{showDiscount:false}),/33,33/);
});
test('repeated partial returns refund each product net of its own discount down to the last cent',()=>{
 let s=sell();const amounts=[];
 for(let i=0;i<3;i++){const sale=s.movements.find(m=>m.id==='sale')!;amounts.push(saleReturnQuote(s,sale,[{productId:'a',qty:1}]).amount);s=returned(s,'return-'+i,'a',1);}
 assert.deepEqual(amounts,[6668,6667,6668]);
 const sale=s.movements.find(m=>m.id==='sale')!;assert.equal(saleReturnQuote(s,sale,[{productId:'b',qty:1}]).amount,10000);
 s=returned(s,'return-b','b',1);assert.equal(totals(s).revenue,0);assert.equal(totals(s).cash,0);assert.equal(s.products[0].stock,3);assert.equal(s.products[1].stock,2);
});
test('selective returns reduce outstanding debt before refunding paid cash',()=>{
 let s=sell(5000);s=returned(s,'first','b',1);const first=s.movements.at(-1)!;
 assert.equal(first.debtReduction,10000);assert.equal(first.cash,0);
 s=returned(s,'second','a',3);assert.equal(s.movements.at(-1)!.cash,-5000);assert.equal(s.debts[0].total,0);
});
test('invalid, mixed and conflicting line discounts cannot change a sale',()=>{
 const base={type:'sale' as const,lines:[{productId:'a',qty:1,discountPercent:10001}],paid:0,contactId:'',due:'2026-10-20'};
 assert.throws(()=>apply(fixture(),base,'bad',at),/100%/);
 assert.throws(()=>apply(fixture(),{...base,lines:[{productId:'a',qty:1,discountPercent:-1}]},'bad',at));
 assert.throws(()=>apply(fixture(),{...base,discountPercent:100,lines:[{productId:'a',qty:1,discountPercent:1000}]},'bad',at));
 assert.throws(()=>apply(fixture(),{...base,lines:[{productId:'a',qty:1,discountPercent:1000},{productId:'a',qty:1,discountPercent:0}]},'bad',at));
});
test('drafts and sale edits retain per-product discount rates',()=>{
 let s=apply(fixture(),{type:'draftSave',kind:'receipt',cart:{a:3,b:1},values:{'lineDiscount:a':'33.33','lineDiscount:b':'0'}},'draft',at);
 assert.equal(s.drafts![0].values['lineDiscount:a'],'33.33');
 s=apply(s,{type:'sale',draftId:'draft',lines:[{productId:'a',qty:3,discountPercent:3333},{productId:'b',qty:1,discountPercent:0}],paid:30003,contactId:'',due:''},'sale',at);
 const original=s.movements.find(m=>m.id==='sale')!;
 s=apply(s,{type:'saleUpdate',saleId:'sale',expectedMovement:original,sale:{type:'sale',lines:[{productId:'a',qty:1,discountPercent:1000},{productId:'b',qty:1,discountPercent:0}],paid:19001,contactId:'',due:''}},'edit',at);
 assert.equal(s.movements.find(m=>m.id==='sale')!.lines![0].discount,1000);
});
test('a fully discounted item can be returned without refunding another product',()=>{
 let s=apply(fixture(),{type:'sale',lines:[{productId:'a',qty:3,discountPercent:10000},{productId:'b',qty:1,discountPercent:0}],paid:10000,contactId:'',due:''},'sale',at);
 const sale=s.movements.find(m=>m.id==='sale')!;
 assert.equal(saleReturnQuote(s,sale,[{productId:'a',qty:3}]).amount,0);
 s=returned(s,'free-return','a',3);assert.equal(s.movements.at(-1)!.cash,0);assert.equal(s.products[0].stock,3);
});
