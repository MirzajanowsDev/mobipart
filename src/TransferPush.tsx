import React,{useEffect,useState} from 'react';
import {Platform} from 'react-native';
import {supabase} from './supabase';
import {Button,Card,Label,Title} from './ui';

export function TransferPush(){
 const [registration,setRegistration]=useState<ServiceWorkerRegistration>();
 const [key,setKey]=useState<string>();
 const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const web=Platform.OS==='web'&&typeof navigator!=='undefined';
 const appleMobile=web&&(/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1));
 const installed=web&&(window.matchMedia('(display-mode: standalone)').matches||
  (navigator as Navigator&{standalone?:boolean}).standalone===true);
 const supported=web&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;

 useEffect(()=>{
  if(!supported||(appleMobile&&!installed))return;
  let active=true;
  async function prepare(){
   const [reg,{data,error}]=await Promise.all([
    navigator.serviceWorker.register('/transfer-push.js').then(()=>navigator.serviceWorker.ready),
    supabase.rpc('branch_push_public_key'),
   ]);
   if(!active)return;
   if(error||typeof data!=='string'||!data)throw Error('Push пока недоступен для этого филиала.');
   const subscription=await reg.pushManager.getSubscription();
   if(!active)return;
   setKey(data);setRegistration(reg);
   if(subscription){
    const {error}=await supabase.rpc('branch_push_subscription',{p_subscription:subscription.toJSON(),p_enabled:true});
    if(active){if(error)throw error;setEnabled(true);}
   }
  }
  void prepare().catch(()=>{if(active)setError('Не удалось настроить push на этом устройстве.');});
  return ()=>{active=false;};
 },[supported,appleMobile,installed]);

 async function toggle(){
  if(!registration||!key||busy)return;
  setBusy(true);setError('');
  try{
   if(enabled){
    const subscription=await registration.pushManager.getSubscription();
    if(subscription){
     const {error}=await supabase.rpc('branch_push_subscription',{p_subscription:subscription.toJSON(),p_enabled:false});
     if(error)throw error;
     await subscription.unsubscribe();
    }
    setEnabled(false);
    return;
   }
   const applicationServerKey=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
   const subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey});
   const {error}=await supabase.rpc('branch_push_subscription',{p_subscription:subscription.toJSON(),p_enabled:true});
   if(error)throw error;
   setEnabled(true);
  }catch{
   setError(Notification.permission==='denied'?'Разрешите уведомления в настройках устройства.':'Не удалось изменить настройку push. Попробуйте ещё раз.');
  }finally{setBusy(false);}
 }

 if(!web)return null;
 return <Card><Title>Push-уведомления о передачах</Title>
  {appleMobile&&!installed?<Label>На iPhone откройте сайт в Safari, добавьте его на экран «Домой» и запустите с иконки.</Label>:
   !supported?<Label>Этот браузер не поддерживает push-уведомления.</Label>:<>
    <Label>{enabled?'Уведомления включены на этом устройстве.':'Получайте уведомления о новых входящих передачах.'}</Label>
    <Button secondary={enabled} disabled={!registration||busy} title={enabled?'Выключить push':'Включить push'} onPress={()=>void toggle()}/>
   </>}
  {!!error&&<Label>{error}</Label>}
 </Card>;
}
