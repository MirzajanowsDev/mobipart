import type {Store} from './domain';
let enabled=localStorage.getItem('store-reminders')==='true';
const shown=new Set<string>();
export async function enableReminders(){enabled=true;localStorage.setItem('store-reminders','true');window.storeDesktop?.notify('Напоминания включены','Проверка долгов работает, пока приложение открыто.');}
export async function reconcile(s:Store){
 if(!enabled)return;
 for(const d of s.debts.filter(d=>!d.paused&&d.total>d.paid)){
  const when=Date.parse(d.due+'T'+(d.dueTime||'10:00')+':00+06:00');
  const key=d.id+':'+d.due+':'+d.dueTime;
  if(when<=Date.now()&&!shown.has(key)){shown.add(key);window.storeDesktop?.notify('Проверьте срок оплаты','Откройте раздел «Долги», чтобы увидеть актуальное состояние.');}
 }
}
export async function clearReminders(){enabled=false;shown.clear();localStorage.removeItem('store-reminders');}
