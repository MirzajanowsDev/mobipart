import {day,type Movement} from './domain.ts';
export type SalesDay={date:string;value:number};
/** Sales after discounts less returns on their own date; excludes debt payments. */
export function salesByDay(movements:Movement[],since:string,until:string):SalesDay[]{
 const start=Date.parse(since+'T00:00:00Z'),end=Date.parse(until+'T00:00:00Z');
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<start||end-start>366*86400000)return [];
 const values=new Map<string,number>();
 for(let at=start;at<=end;at+=86400000)values.set(new Date(at).toISOString().slice(0,10),0);
 for(const movement of movements){
  if(movement.voided||movement.kind!=='sale'&&movement.kind!=='return')continue;
  const date=day(new Date(movement.at));if(values.has(date))values.set(date,values.get(date)!+movement.revenue);
 }
 return Array.from(values,([date,value])=>({date,value}));
}
export function salesByMonth(days:SalesDay[]):SalesDay[]{
 const totals=new Map<string,number>();
 for(const point of days){const month=point.date.slice(0,7)+'-01';totals.set(month,(totals.get(month)||0)+point.value);}
 return Array.from(totals,([date,value])=>({date,value}));
}
export function salesByMonthRange(movements:Movement[],since:string,until:string):SalesDay[]{
 const values=new Map<string,number>(),start=new Date(since+'T00:00:00Z'),end=new Date(until+'T00:00:00Z');
 if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<start)return [];
 const cursor=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth(),1));
 while(cursor<=end){const key=cursor.toISOString().slice(0,10);values.set(key,0);cursor.setUTCMonth(cursor.getUTCMonth()+1);}
 for(const m of movements){if(m.voided||(m.kind!=='sale'&&m.kind!=='return'))continue;const date=day(new Date(m.at));if(date<since||date>until)continue;const key=date.slice(0,7)+'-01';if(values.has(key))values.set(key,values.get(key)!+m.revenue);}
 return Array.from(values,([date,value])=>({date,value}));
}
