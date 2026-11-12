import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {desktopA4Preview} from '../src/a4Preview.ts';
const html='<!doctype html><html><head><title>Чек</title></head><body>Документ</body></html>';
test('Предпросмотр на ПК получает размер листа только в режиме экрана',()=>{
 const rendered=desktopA4Preview(html,true);
 assert.match(rendered,/@media screen/);assert.match(rendered,/width:210mm/);assert.match(rendered,/min-height:297mm/);assert.match(rendered,/<\/head><body>Документ/);
});
test('Мобильный документ остаётся неизменным',()=>assert.equal(desktopA4Preview(html,false),html));
