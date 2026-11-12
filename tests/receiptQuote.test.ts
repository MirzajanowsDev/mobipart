import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {receiptQuote} from '../src/receiptQuote.ts';
const product={id:'new',name:'Новый',code:'',category:'',price:150000,cost:80000,stock:2,minimum:0};
test('Приёмка сохраняет продажную цену нового товара и считает долг по закупочной цене',()=>{
 const quote=receiptQuote([{product,qty:3,isNew:true}],{new:'700'},true,'500');
 assert.equal(quote.lines[0].product?.price,150000);assert.equal(quote.lines[0].product?.cost,70000);
 assert.equal(quote.lines[0].product?.stock,3);assert.equal(quote.total,210000);assert.equal(quote.paid,50000);
});
test('Приёмка допускает поступление при нулевом остатке и отклоняет переплату',()=>{
 const item={product:{...product,stock:0},qty:4,isNew:false};
 assert.equal(receiptQuote([item],{},false,'0').total,320000);
 assert.throws(()=>receiptQuote([item],{},true,'4000'),/Оплата больше/);
});
