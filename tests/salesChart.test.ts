import test from 'node:test';
import assert from 'node:assert/strict';
import {salesByDay} from '../src/salesChart.ts';
import type {Movement} from '../src/domain.ts';
const movement=(date:string,kind:Movement['kind'],revenue:number,voided=false):Movement=>({id:date+kind,at:date+'T12:00:00+06:00',kind,revenue,cash:revenue,cogs:0,expense:0,category:'',title:'',voided});
test('daily sales fill empty days and count net sale values and returns on their own dates',()=>{
 const data=[movement('2026-10-18','sale',54000),movement('2026-10-18','sale',30000),movement('2026-10-20','return',-27000),movement('2026-10-19','payment',10000),movement('2026-10-18','sale',99999,true),movement('2026-10-01','sale',50000),movement('2026-10-21','sale',50000)];
 assert.deepEqual(salesByDay(data,'2026-10-18','2026-10-20'),[{date:'2026-10-18',value:84000},{date:'2026-10-19',value:0},{date:'2026-10-20',value:-27000}]);
});
test('calendar series cross month boundaries and reject invalid or excessive ranges',()=>{
 assert.deepEqual(salesByDay([],'2026-09-30','2026-10-01').map(p=>p.date),['2026-09-30','2026-10-01']);assert.equal(salesByDay([],'2026-10-20','2026-10-20').length,1);
 for(const [since,until] of [['bad','2026-10-20'],['2026-10-21','2026-10-20'],['2020-01-01','2026-10-20']])assert.deepEqual(salesByDay([],since,until),[]);
});
