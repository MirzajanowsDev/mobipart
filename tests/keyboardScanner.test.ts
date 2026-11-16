import {setTimeout as wait} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {keyboardScanner} from '../src/keyboardScanner.ts';

function key(key:string,timeStamp:number){
 return {key,timeStamp,repeat:false,isComposing:false,ctrlKey:false,altKey:false,metaKey:false};
}

test('fast scanner input accepts Enter and Tab without submitting twice',()=>{
 const codes:string[]=[];
 const scanner=keyboardScanner(code=>codes.push(code));
 [...'00Ab-7'].forEach((char,i)=>scanner.keyDown(key(char,100+i*8),false));
 assert.equal(scanner.keyDown(key('Enter',151),false),true);
 assert.equal(scanner.keyDown(key('Enter',152),false),false);
 [...'QR/123'].forEach((char,i)=>scanner.keyDown(key(char,200+i*8),false));
 assert.equal(scanner.keyDown(key('Tab',250),false),true);
 assert.deepEqual(codes,['00Ab-7','QR/123']);
});

test('a rapid scan can finish without a suffix outside the search field',async()=>{
 const codes:string[]=[];
 const scanner=keyboardScanner(code=>codes.push(code));
 [...'ABC123'].forEach((char,i)=>scanner.keyDown(key(char,100+i*9),true));
 await wait(170);
 assert.deepEqual(codes,['ABC123']);
});

test('manual typing, composing and a reset never open a product',async()=>{
 const codes:string[]=[];
 const scanner=keyboardScanner(code=>codes.push(code));
 [...'name'].forEach((char,i)=>scanner.keyDown(key(char,100+i*70),false));
 assert.equal(scanner.keyDown(key('Enter',325),false),false);
 [...'123456'].forEach((char,i)=>scanner.keyDown(key(char,400+i*8),false));
 await wait(170);
 assert.deepEqual(codes,[]);
 scanner.keyDown({...key('x',620),isComposing:true},true);
 assert.equal(scanner.keyDown(key('Enter',630),true),false);
 [...'7890'].forEach((char,i)=>scanner.keyDown(key(char,700+i*8),true));
 scanner.reset();
 await wait(170);
 assert.deepEqual(codes,[]);
});
