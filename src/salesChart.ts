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
