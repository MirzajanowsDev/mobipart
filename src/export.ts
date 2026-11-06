import {File,Paths} from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type {Store} from './domain';
export async function exportData(s:Store,kind:'csv'|'json'){
 if(!await Sharing.isAvailableAsync())throw Error('Системное меню отправки недоступно');
 const cell=(v:unknown)=>'"'+String(v).replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';
 const content=kind==='json'?JSON.stringify(s,null,2):'\ufeff'+[['Дата','Операция','Деньги (сом)','Выручка (сом)','Расход (сом)'],...s.movements.filter(m=>!m.voided).map(m=>[m.at,m.title,m.cash/100,m.revenue/100,m.expense/100])].map(r=>r.map(cell).join(';')).join('\r\n');
 const f=new File(Paths.cache,'store-export-'+Date.now()+'.'+kind);f.create();f.write(content);await Sharing.shareAsync(f.uri,{mimeType:kind==='json'?'application/json':'text/csv',dialogTitle:'Экспорт содержит данные магазина'});
}
