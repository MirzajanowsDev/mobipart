import * as Notifications from 'expo-notifications';
import type {Store} from './domain';
Notifications.setNotificationHandler({handleNotification:async()=>({shouldPlaySound:false,shouldSetBadge:false,shouldShowBanner:true,shouldShowList:true})});
export async function enableReminders(){
 await Notifications.setNotificationChannelAsync('debts',{name:'Напоминания о долгах',importance:Notifications.AndroidImportance.DEFAULT});
 const p=await Notifications.requestPermissionsAsync();if(!p.granted)throw Error('Уведомления не разрешены. Сводка остаётся в приложении.');
}
// Local MVP, not a server scheduler. Generic text avoids stale amounts on lock screen.
async function schedule(s:Store){
 if(!(await Notifications.getPermissionsAsync()).granted)return;
 await Notifications.setNotificationChannelAsync('stock',{name:'Остатки товаров',importance:Notifications.AndroidImportance.DEFAULT});
 const planned=await Notifications.getAllScheduledNotificationsAsync();
 for(const n of planned)if(n.identifier.startsWith('debt-'))await Notifications.cancelScheduledNotificationAsync(n.identifier);
 for(const d of s.debts.filter(d=>!d.paused&&d.total>d.paid)){
  const when=new Date(d.due+'T'+(d.dueTime||'10:00')+':00+06:00');if(when.getTime()<=Date.now())continue;
  await Notifications.scheduleNotificationAsync({identifier:'debt-'+d.id,content:{title:'Проверьте срок оплаты',body:'Откройте магазин, чтобы увидеть актуальное состояние обязательства.',data:{debtId:d.id}},trigger:{type:Notifications.SchedulableTriggerInputTypes.DATE,date:when,channelId:'debts'}});
 }
 const low=s.products.filter(p=>!p.archived&&p.stock<=p.minimum),lowIds=new Set(low.map(p=>'stock-'+p.id));
 const presented=await Notifications.getPresentedNotificationsAsync(),presentedStock=new Set(presented.filter(n=>n.request.identifier.startsWith('stock-')).map(n=>n.request.identifier));
 for(const n of planned)if(n.identifier.startsWith('stock-')&&!lowIds.has(n.identifier))await Notifications.cancelScheduledNotificationAsync(n.identifier);
 for(const n of presented)if(n.request.identifier.startsWith('stock-')&&!lowIds.has(n.request.identifier))await Notifications.dismissNotificationAsync(n.request.identifier);
 for(const p of low){const identifier='stock-'+p.id;if(planned.some(n=>n.identifier===identifier)||presentedStock.has(identifier))continue;
  await Notifications.scheduleNotificationAsync({identifier,content:{title:'Мало товара: '+p.name,body:`Осталось ${p.stock} ${p.unit||'шт.'}. Порог: ${p.minimum}.`,data:{productId:p.id}},trigger:{type:Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,seconds:2,channelId:'stock'}});
 }
}
let queue:Promise<void>=Promise.resolve();
export function reconcile(s:Store){const next=queue.then(()=>schedule(s));queue=next.catch(()=>{});return next;}

export async function clearReminders(){
 const planned=await Notifications.getAllScheduledNotificationsAsync();
 for(const n of planned)if(n.identifier.startsWith('debt-')||n.identifier.startsWith('stock-'))await Notifications.cancelScheduledNotificationAsync(n.identifier);
 const shown=await Notifications.getPresentedNotificationsAsync();
 for(const n of shown)if(n.request.identifier.startsWith('debt-')||n.request.identifier.startsWith('stock-'))await Notifications.dismissNotificationAsync(n.request.identifier);
}
