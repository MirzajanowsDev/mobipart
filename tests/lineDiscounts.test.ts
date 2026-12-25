import {saleCatalogPrice,unitSalePrice} from '../src/salePricing.ts';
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
 const html=receiptHTML(r);
 assert.doesNotMatch(html,/Скидка|33,33/);
 assert.match(html,/300,03/);
});
test('a higher sale price is stored in the receipt and profit while the catalog price stays unchanged',()=>{
 const s=fixture(),command={type:'sale',lines:[{productId:'a',qty:2,price:13000}],paid:26000,contactId:'',customerName:'Клиент',due:''} as const;
 const sold=apply(s,{...command,lines:[...command.lines]},'raised',at);
 assert.equal(sold.products.find(p=>p.id==='a')?.price,10001);
 assert.equal(sold.movements[0].lines?.[0].price,13000);
 assert.equal(totals(sold).profit,18000);
 assert.doesNotMatch(receiptHTML(saleReceipt(sold,'raised')),/Скидка/);
 assert.equal(saleReturnQuote(sold,sold.movements[0],[{productId:'a',qty:1}]).refund,13000);
 const lower=apply(s,{...command,paid:18000,lines:[{productId:'a',qty:2,price:9000}]},'lower',at);
 assert.equal(lower.products.find(p=>p.id==='a')?.price,10001);assert.equal(lower.movements[0].lines?.[0].price,9000);assert.equal(totals(lower).profit,10000);assert.equal(saleReturnQuote(lower,lower.movements[0],[{productId:'a',qty:1}]).refund,9000);assert.doesNotMatch(receiptHTML(saleReceipt(lower,'lower')),/Скидка/);
 assert.throws(()=>apply(s,{...command,lines:[{...command.lines[0],discountPercent:1000}]},'discounted',at),/скидка не применяется/);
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
 const base={type:'sale' as const,lines:[{productId:'a',qty:1,discountPercent:10001}],paid:0,contactId:'',customerName:'Клиент',due:'2026-10-20'};
 assert.throws(()=>apply(fixture(),base,'bad',at),/100%/);
 assert.throws(()=>apply(fixture(),{...base,lines:[{productId:'a',qty:1,discountPercent:-1}]},'bad',at));
 assert.throws(()=>apply(fixture(),{...base,discountPercent:100,lines:[{productId:'a',qty:1,discountPercent:1000}]},'bad',at));
 assert.throws(()=>apply(fixture(),{...base,lines:[{productId:'a',qty:1,discountPercent:1000},{productId:'a',qty:1,discountPercent:0}]},'bad',at));
});
test('drafts and sale edits retain per-product discount rates',()=>{
 let s=apply(fixture(),{type:'draftSave',kind:'receipt',cart:{a:3,b:1},values:{'lineDiscount:a':'33.33','lineDiscount:b':'0'}},'draft',at);
 assert.equal(s.drafts![0].values['lineDiscount:a'],'33.33');
 s=apply(s,{type:'sale',draftId:'draft',lines:[{productId:'a',qty:3,discountPercent:3333},{productId:'b',qty:1,discountPercent:0}],paid:30003,contactId:'',customerName:'Клиент',due:''},'sale',at);
 const original=s.movements.find(m=>m.id==='sale')!;
 s=apply(s,{type:'saleUpdate',saleId:'sale',expectedMovement:original,sale:{type:'sale',lines:[{productId:'a',qty:1,discountPercent:1000},{productId:'b',qty:1,discountPercent:0}],paid:19001,contactId:'',customerName:'Клиент',due:''}},'edit',at);
 assert.equal(s.movements.find(m=>m.id==='sale')!.lines![0].discount,1000);
});
test('a fully discounted item can be returned without refunding another product',()=>{
 let s=apply(fixture(),{type:'sale',lines:[{productId:'a',qty:3,discountPercent:10000},{productId:'b',qty:1,discountPercent:0}],paid:10000,contactId:'',customerName:'Клиент',due:''},'sale',at);
 const sale=s.movements.find(m=>m.id==='sale')!;
 assert.equal(saleReturnQuote(s,sale,[{productId:'a',qty:3}]).amount,0);
 s=returned(s,'free-return','a',3);assert.equal(s.movements.at(-1)!.cash,0);assert.equal(s.products[0].stock,3);
});

test('единая оптовая или дилерская цена, ручная цена и итог чека',()=>{
 const s=fixture();
 const product=s.products[0];
 product.dealerPrice=7000;
 assert.equal(saleCatalogPrice(product,'wholesale'),product.price);
 assert.equal(saleCatalogPrice(product,'dealer'),7000);
 assert.equal(saleCatalogPrice({...product,dealerPrice:0},'dealer'),null);
 assert.throws(()=>unitSalePrice('',null),/Укажите дилерскую цену/);
 assert.equal(unitSalePrice('65,50',null),6550);
 const price=unitSalePrice('',saleCatalogPrice(product,'dealer'));
 const total=price*2;
 const sold=apply(s,{type:'sale',lines:[{productId:product.id,qty:2,price}],paid:total,
  expectedTotal:total,contactId:'',customerName:'Клиент',due:''},'dealer-check',at);
 const receipt=saleReceipt(sold,'dealer-check',at);
 assert.equal(receipt.total,total);
 assert.equal(receipt.lines[0].price,price);
 assert.equal(sold.products[0].price,product.price);
 assert.equal(sold.products[0].dealerPrice,7000);
});

test('черновик сохраняет выбор дилерской цены и отклоняет неподдерживаемый тип',()=>{
 const draft={type:'draftSave' as const,kind:'receipt' as const,values:{salePriceTier:'dealer'},cart:{a:1}};
 const saved=apply(fixture(),draft,'dealer-draft',at);
 assert.equal(saved.drafts?.[0]?.values.salePriceTier,'dealer');
 assert.throws(()=>apply(fixture(),{...draft,values:{salePriceTier:'cost'}},'bad-tier',at),/цена черновика/);
});