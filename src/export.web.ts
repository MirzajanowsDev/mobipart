import type {Store} from './domain';
export async function exportData(s:Store,kind:'csv'|'json'){
 const cell=(v:unknown)=>'"'+String(v).replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';
 const content=kind==='json'?JSON.stringify(s,null,2):'\ufeff'+[['Дата','Операция','Деньги (сом)','Выручка (сом)','Расход (сом)'],...s.movements.filter(m=>!m.voided).map(m=>[m.at,m.title,m.cash/100,m.revenue/100,m.expense/100])].map(r=>r.map(cell).join(';')).join('\r\n');
 const url=URL.createObjectURL(new Blob([content],{type:kind==='json'?'application/json':'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='store-export-'+Date.now()+'.'+kind;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
