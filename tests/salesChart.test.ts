import test from 'node:test';
import assert from 'node:assert/strict';
import {salesByDay,salesByMonth,salesByMonthRange} from '../src/salesChart.ts';
import {reportPeriodBounds} from '../src/domain.ts';
import type {Movement} from '../src/domain.ts';
const movement=(date:string,kind:Movement['kind'],revenue:number,voided=false):Movement=>({id:date+kind,at:date+'T12:00:00+06:00',kind,revenue,cash:revenue,cogs:0,expense:0,category:'',title:'',voided});
test('daily sales fill empty days and count net sale values and returns on their own dates',()=>{
 const data=[movement('2026-10-18','sale',54000),movement('2026-10-18','sale',30000),movement('2026-10-20','return',-27000),movement('2026-10-19','payment',10000),movement('2026-10-18','sale',99999,true),movement('2026-10-01','sale',50000),movement('2026-10-21','sale',50000)];
 assert.deepEqual(salesByDay(data,'2026-10-18','2026-10-20'),[{date:'2026-10-18',value:84000},{date:'2026-10-19',value:0},{date:'2026-10-20',value:-27000}]);
});
test('report periods follow the chosen date and calendar boundaries',()=>{
 assert.deepEqual(reportPeriodBounds('day','2024-02-29','2026-11-06'),{since:'2024-02-29',until:'2024-02-29'});
 assert.deepEqual(reportPeriodBounds('week','2026-01-01','2026-11-06'),{since:'2025-12-29',until:'2026-01-04'});
 assert.deepEqual(reportPeriodBounds('month','2024-02-15','2026-11-06'),{since:'2024-02-01',until:'2024-02-29'});
 assert.deepEqual(reportPeriodBounds('year','2024-09-10','2026-11-06'),{since:'2024-01-01',until:'2024-12-31'});
 assert.deepEqual(reportPeriodBounds('month','2026-11-06','2026-11-06'),{since:'2026-11-01',until:'2026-11-06'});
});
test('annual chart sums sales and returns into their calendar month',()=>{
 const daily=salesByDay([movement('2024-01-01','sale',10000),movement('2024-01-31','return',-2000),movement('2024-02-29','sale',3000)],'2024-01-01','2024-12-31');
 const monthly=salesByMonth(daily);assert.equal(monthly.length,12);assert.equal(monthly[0].value,8000);assert.equal(monthly[1].value,3000);assert.equal(monthly[11].value,0);
});
test('custom multi-year ranges aggregate months and exclude days outside the range',()=>{
 const data=[movement('2023-12-30','sale',500),movement('2023-12-31','sale',1000),movement('2025-02-01','sale',4000),movement('2025-02-02','sale',9000)];
 const result=salesByMonthRange(data,'2023-12-31','2025-02-01');
 assert.equal(result.length,15);assert.equal(result[0].value,1000);assert.equal(result.at(-1)?.value,4000);
});
test('calendar series cross month boundaries and reject invalid or excessive ranges',()=>{
 assert.deepEqual(salesByDay([],'2026-09-30','2026-10-01').map(p=>p.date),['2026-09-30','2026-10-01']);assert.equal(salesByDay([],'2026-10-20','2026-10-20').length,1);
 for(const [since,until] of [['bad','2026-10-20'],['2026-10-21','2026-10-20'],['2020-01-01','2026-10-20']])assert.deepEqual(salesByDay([],since,until),[]);
});
