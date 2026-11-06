import {test} from 'node:test';
import {strict as a} from 'node:assert';
import {apply,empty,totals,type Store,type Command} from '../src/domain.ts';
import {contactAccount,debtAccounts,debtHistory,saleCustomer} from '../src/debtAccounts.ts';
import {saleReceipt} from '../src/receipt.ts';
const at='2026-10-03T10:00:00Z',due='2026-10-10';
function fixture(){
 const s=empty();s.contacts.push({id:'c',name:'Клиент',phone:'+996700111222',note:''});
 s.products.push({id:'p',name:'Товар',code:'',category:'',price:2_000_000,cost:800_000,stock:5,minimum:1});
 return apply(s,{type:'debt',contactId:'c',side:'receivable',amount:5_000_000,due},'opening',at);
}
const sale:Extract<Command,{type:'sale'}>={type:'sale',contactId:'c',customerName:'Клиент',lines:[{productId:'p',qty:1}],paid:0,due};
function sold(){return apply(fixture(),sale,'sale',at);}
test('50 000 начального долга + 20 000 продажи = 70 000 долга и только 20 000 выручки',()=>{
 const s=sold(),t=totals(s,'2026-10-01','2026-10-03'),accounts=debtAccounts(s);
 a.equal(accounts.length,1);a.equal(accounts[0].remaining,7_000_000);a.equal(accounts[0].debts.length,2);
 a.equal(t.revenue,2_000_000);a.equal(t.receivable,7_000_000);a.equal(t.cash,0);a.equal(t.profit,1_200_000);
 a.equal(saleReceipt(s,'sale').remaining,2_000_000);a.equal(saleReceipt(s,'sale').customerDebt,7_000_000);
 a.equal(debtHistory(s,accounts[0]).length,2);
});
test('погашения обоих долгов меняют деньги и общий долг, без повторной выручки',()=>{
 let s=sold();s=apply(s,{type:'payment',debtId:'opening-debt',amount:1_000_000,paymentMethod:'cash'},'pay-opening',at);
 s=apply(s,{type:'payment',debtId:'sale-debt',amount:500_000,paymentMethod:'transfer'},'pay-sale',at);
 a.equal(totals(s).receivable,5_500_000);a.equal(totals(s).revenue,2_000_000);a.equal(totals(s).cash,1_500_000);
 const receipt=saleReceipt(s,'sale');a.equal(receipt.paid,500_000);a.equal(receipt.transferPaid,500_000);a.equal(receipt.customerDebt,5_500_000);
 a.equal(debtHistory(s,contactAccount(s,'c','receivable')).length,4);
});
test('изменение и отмена платежа пересчитывают долг, отчёт и чек',()=>{
 let s=apply(sold(),{type:'payment',debtId:'sale-debt',amount:500_000,paymentMethod:'cash'},'pay',at);
 let m=s.movements.find(m=>m.id==='pay')!;
 s=apply(s,{type:'paymentUpdate',paymentId:m.id,expectedMovement:m,amount:700_000,paymentMethod:'transfer'},'edit-pay',at);
 a.equal(totals(s).cash,700_000);a.equal(totals(s).receivable,6_300_000);a.equal(saleReceipt(s,'sale').cashPaid,0);a.equal(saleReceipt(s,'sale').transferPaid,700_000);
 a.throws(()=>apply(s,{type:'paymentUpdate',paymentId:'pay',expectedMovement:m,amount:1,paymentMethod:'cash'},'stale-pay',at));
 m=s.movements.find(m=>m.id==='pay')!;
 a.throws(()=>apply(s,{type:'paymentUpdate',paymentId:'pay',expectedMovement:m,amount:2_000_001,paymentMethod:'cash'},'overpay',at));
 s=apply(s,{type:'paymentVoid',paymentId:'pay',expectedMovement:m},'void-pay',at);
 a.equal(totals(s).cash,0);a.equal(totals(s).receivable,7_000_000);a.equal(saleReceipt(s,'sale').paid,0);a.equal(saleReceipt(s,'sale').transferPaid,0);
 a.equal(debtHistory(s,contactAccount(s,'c','receivable')).find(r=>r.movement.id==='pay')?.movement.voided,true);
 s=apply(s,{type:'saleVoid',saleId:'sale'},'void-sale',at);a.equal(totals(s).receivable,5_000_000);a.equal(totals(s).revenue,0);a.equal(s.products[0].stock,5);
});
test('начальный долг можно изменить и отменить с сохранением истории',()=>{
 let s=fixture(),d=s.debts[0];
 s=apply(s,{type:'debtUpdate',debtId:d.id,expectedDebt:d,contactId:'c',customerName:'Клиент',amount:6_000_000,due,dueTime:'11:00'},'edit-opening',at);
 a.equal(totals(s).receivable,6_000_000);a.equal(totals(s).revenue,0);a.equal(totals(s).cash,0);
 d=s.debts[0];s=apply(s,{type:'debtVoid',debtId:d.id,expectedDebt:d},'void-opening',at);
 a.equal(totals(s).receivable,0);a.equal(debtHistory(s,contactAccount(s,'c','receivable'))[0].movement.voided,true);
});
test('изменение документа атомарно пересчитывает склад и долг, без нового номера',()=>{
 const s=sold(),m=s.movements.find(m=>m.id==='sale')!;
 const updated=apply(s,{type:'saleUpdate',saleId:'sale',expectedMovement:m,sale:{...sale,lines:[{productId:'p',qty:2}],paid:500_000}},'edit-sale',at);
 a.equal(s.products[0].stock,4);a.equal(updated.products[0].stock,3);a.equal(totals(updated).receivable,8_500_000);a.equal(totals(updated).revenue,4_000_000);a.equal(totals(updated).cash,500_000);
 a.equal(updated.movements.filter(m=>m.kind==='sale').length,1);a.equal(updated.movements.find(m=>m.id==='sale')?.documentNumber,m.documentNumber);
 a.equal(apply(updated,{type:'saleUpdate',saleId:'sale',expectedMovement:m,sale},'edit-sale',at),updated);
 a.throws(()=>apply(s,{type:'saleUpdate',saleId:'sale',expectedMovement:m,sale:{...sale,lines:[{productId:'p',qty:6}]}},'oversell',at));
 a.equal(s.products[0].stock,4);a.equal(totals(s).receivable,7_000_000);
});
test('платежи нельзя потерять при уменьшении или удалении начального долга',()=>{
 const s=apply(fixture(),{type:'payment',debtId:'opening-debt',amount:1_000_000},'paid',at),d=s.debts[0];
 a.throws(()=>apply(s,{type:'debtUpdate',debtId:d.id,expectedDebt:d,contactId:'c',customerName:'Клиент',amount:999_999,due},'bad-edit',at));
 a.throws(()=>apply(s,{type:'debtVoid',debtId:d.id,expectedDebt:d},'bad-void',at));
});
test('долг без контакта можно привязать к выбранному клиенту',()=>{
 let s=apply(fixture(),{type:'debt',contactId:'',customerName:'Клиент',side:'receivable',amount:2_000_000,due},'unlinked',at);
 a.equal(debtAccounts(s).length,2);const d=s.debts[1];
 s=apply(s,{type:'debtUpdate',debtId:d.id,expectedDebt:d,contactId:'c',customerName:'Клиент',amount:d.total,due},'link',at);
 a.equal(debtAccounts(s).length,1);a.equal(contactAccount(s,'c','receivable').remaining,7_000_000);
 a.equal(saleCustomer(s.contacts,'c','другое имя',20).contactId,'c');
 a.throws(()=>saleCustomer(s.contacts,'','',20));
});
test('отчёт и журнал исключают будущие и аннулированные операции одинаково',()=>{
 let s=sold();s=apply(s,{...sale,paid:2_000_000},'future','2026-10-20T10:00:00Z');
 a.equal(totals(s,'2026-10-01','2026-10-03').revenue,2_000_000);a.equal(totals(s,'2026-10-01','2026-10-03').cash,0);
 s=apply(s,{type:'saleVoid',saleId:'sale'},'cancel',at);a.equal(totals(s,'2026-10-01','2026-10-03').revenue,0);
});
test('история контакта содержит полностью оплаченную продажу без долга',()=>{
 const s=apply(fixture(),{...sale,paid:2_000_000},'paid-sale',at);
 a.equal(debtHistory(s,contactAccount(s,'c','receivable')).length,2);
 a.equal(contactAccount(s,'c','payable').remaining,0);a.equal(debtHistory(s,contactAccount(s,'c','payable')).length,0);
});
test('кредиторский долг и отмена его оплаты имеют правильный знак',()=>{
 let s:Store=apply(empty(),{type:'debt',contactId:'',customerName:'Поставщик',side:'payable',amount:5_000_000,due},'payable',at);
 s=apply(s,{type:'payment',debtId:'payable-debt',amount:1_000_000},'payment',at);a.equal(totals(s).cash,-1_000_000);a.equal(totals(s).payable,4_000_000);
 const m=s.movements.find(m=>m.id==='payment')!;s=apply(s,{type:'paymentVoid',paymentId:m.id,expectedMovement:m},'undo',at);a.equal(totals(s).cash,0);a.equal(totals(s).payable,5_000_000);
});
