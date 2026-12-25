import {test} from 'node:test';
import {strict as a} from 'node:assert';
import {apply,empty,saleReturnLines,saleReturnQuote,storeReport,totals,type Store,type Command} from '../src/domain.ts';
import {saleReceipt,receiptHTML} from '../src/receipt.ts';
const soldAt='2026-10-01T10:00:00Z',returnedAt='2026-10-10T10:00:00Z';
function sale(paid=1800,discount=200){
 let s=empty();s.products=[{id:'p',name:'Товар',code:'',category:'',price:1000,cost:400,stock:5,minimum:0}];s.contacts=[{id:'c',name:'Клиент',phone:'',note:''}];
 return apply(s,{type:'sale',lines:[{productId:'p',qty:2}],paid,discount,contactId:'c',due:'2026-10-20'},'sale',soldAt);
}
function command(s:Store,qty:number):Extract<Command,{type:'saleReturn'}>{const m=s.movements.find(m=>m.id==='sale')!;return {type:'saleReturn',saleId:m.id,expectedMovement:m,expectedDebt:s.debts.find(d=>d.id===m.debtId),lines:[{productId:'p',qty}],paymentMethod:'cash'};}
test('частичный и полный возврат восстанавливают склад, деньги и прибыль с сохранением истории',()=>{
 const s=sale(),first=apply(s,command(s,1),'return1',returnedAt),all=apply(first,command(first,1),'return2',returnedAt);
 a.equal(first.products[0].stock,4);a.equal(first.movements.at(-1)?.cash,-900);a.equal(totals(first).cash,900);a.equal(storeReport(first).grossProfit,500);
 a.equal(all.products[0].stock,5);a.equal(totals(all).cash,0);a.equal(totals(all).revenue,0);a.equal(storeReport(all).grossProfit,0);a.equal(saleReturnLines(all,all.movements[0]).length,0);a.equal(all.movements.length,3);a.equal(all.movements[0].cash,1800);
});
test('возврат сначала уменьшает долг, затем возвращает уже полученные деньги',()=>{
 const s=sale(600),quote=saleReturnQuote(s,s.movements[0],[{productId:'p',qty:1}]);a.equal(quote.debtReduction,900);a.equal(quote.refund,0);
 const first=apply(s,command(s,1),'return1',returnedAt);a.equal(first.debts[0].total,300);a.equal(totals(first).cash,600);
 const all=apply(first,command(first,1),'return2',returnedAt);a.equal(all.debts[0].total,0);a.equal(all.movements.at(-1)?.cash,-600);a.equal(totals(all).receivable,0);a.equal(storeReport(all).grossProfit,0);
});
test('последующие платежи возвращаются, чек и PDF отражают возвраты',()=>{
 let s=sale(600);s=apply(s,{type:'payment',debtId:'sale-debt',amount:700,paymentMethod:'transfer'},'payment','2026-10-05T10:00:00Z');
 const returned=apply(s,command(s,2),'return',returnedAt),receipt=saleReceipt(returned,'sale');
 a.equal(returned.movements.at(-1)?.cash,-1300);a.equal(returned.debts[0].total,700);a.equal(returned.debts[0].paid,700);a.equal(receipt.total,0);a.equal(receipt.paid,0);a.equal(receipt.remaining,0);a.equal(receipt.refundedAmount,1300);a.equal(receipt.status,'Полностью возвращено');a.doesNotMatch(receiptHTML(receipt),/возвращено|возврат/iu);a.equal(storeReport(returned).grossProfit,0);
});
test('возврат отражается в своём периоде и не переписывает прибыль прошлой продажи',()=>{
 const s=sale(),returned=apply(s,command(s,2),'return',returnedAt);
 a.equal(storeReport(returned,'2026-10-01','2026-10-09').grossProfit,1000);a.equal(storeReport(returned,'2026-10-10','2026-10-10').grossProfit,-1000);a.equal(storeReport(returned).grossProfit,0);
});
test('серия возвратов точно распределяет скидку до последней копейки',()=>{
 let s=sale(0,1);s.products[0].price=101;s=apply(s,{type:'saleVoid',saleId:'sale'},'void',soldAt);s=apply(s,{type:'sale',lines:[{productId:'p',qty:3}],paid:302,discount:1,contactId:'c',due:'2026-10-20'},'new-sale',soldAt);s.movements=s.movements.filter(m=>!m.voided);s.movements[0].id='sale';
 for(let i=0;i<3;i++)s=apply(s,command(s,1),'return'+i,returnedAt);
 a.equal(s.movements.filter(m=>m.kind==='return').reduce((sum,m)=>sum-m.revenue,0),302);a.equal(totals(s).cash,0);
});
test('цены из продажи сохраняются при переоценке и удалении товара, бесплатный товар возвращается',()=>{
 const s=sale();s.products[0].price=9999;s.products[0].cost=8888;s.products[0].archived=true;
 const returned=apply(s,command(s,1),'return',returnedAt);a.equal(returned.movements.at(-1)?.revenue,-900);a.equal(returned.movements.at(-1)?.cogs,-400);a.equal(returned.products[0].stock,4);
 const free=sale();free.movements[0].revenue=0;free.movements[0].cash=0;free.movements[0].discount=2000;const all=apply(free,command(free,2),'return',returnedAt);a.equal(all.products[0].stock,5);a.equal(all.movements.at(-1)?.cash,0);a.equal(storeReport(all).grossProfit,0);
});
test('повтор запроса идемпотентен, лишнее количество и устаревшие оплаты отклоняются',()=>{
 const s=sale(600),c=command(s,1),returned=apply(s,c,'return',returnedAt);a.equal(apply(returned,c,'return',returnedAt),returned);a.throws(()=>apply(returned,c,'again',returnedAt),/изменилась/);a.throws(()=>apply(s,command(s,3),'too-many',returnedAt),/превышает/);a.throws(()=>apply(s,command(s,0),'zero',returnedAt),/Количество/);
 const paid=apply(s,{type:'payment',debtId:'sale-debt',amount:100},'payment',returnedAt);a.throws(()=>apply(paid,c,'stale',returnedAt),/изменилась/);
});
test('после возврата нельзя отменить исходную продажу или платежи, новый платёж допустим',()=>{
 let s=sale(600);s=apply(s,{type:'payment',debtId:'sale-debt',amount:100},'payment',soldAt);s=apply(s,command(s,1),'return',returnedAt);
 a.throws(()=>apply(s,{type:'saleVoid',saleId:'sale'},'void',returnedAt),/После возврата/);a.throws(()=>apply(s,{type:'paymentVoid',paymentId:'payment',expectedMovement:s.movements[1]},'void-pay',returnedAt),/После возврата/);
 const paid=apply(s,{type:'payment',debtId:'sale-debt',amount:200},'payment2',returnedAt);a.equal(totals(paid).receivable,0);
});

test('поступления по продажам разделены по способу оплаты и дате фактического движения денег',()=>{
 let s=sale(600);
 s=apply(s,{type:'payment',debtId:'sale-debt',amount:700,paymentMethod:'transfer'},'transfer-in','2026-10-05T10:00:00Z');
 s=apply(s,{type:'debt',contactId:'c',side:'receivable',amount:400,due:'2026-10-20'},'initial-debt',soldAt);
 s=apply(s,{type:'payment',debtId:'initial-debt-debt',amount:200,paymentMethod:'transfer'},'initial-payment','2026-10-05T10:00:00Z');
 s=apply(s,{...command(s,2),paymentMethod:'transfer'},'refund',returnedAt);

 const month=storeReport(s,'2026-10-01','2026-10-31');
 a.deepEqual(month.saleReceipts,{cash:{received:600,refunded:0},transfer:{received:700,refunded:1300}});
 a.deepEqual(storeReport(s,'2026-10-01','2026-10-01').saleReceipts,{cash:{received:600,refunded:0},transfer:{received:0,refunded:0}});
 a.deepEqual(storeReport(s,'2026-10-05','2026-10-05').saleReceipts,{cash:{received:0,refunded:0},transfer:{received:700,refunded:0}});
 a.deepEqual(storeReport(s,'2026-10-10','2026-10-10').saleReceipts,{cash:{received:0,refunded:0},transfer:{received:0,refunded:1300}});
 a.equal(month.openingDebtReceived,200);
 a.equal(month.salesRevenue,0);
});