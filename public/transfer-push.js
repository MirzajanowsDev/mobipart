self.addEventListener('push',event=>{
 let data={};
 try{data=event.data?.json()||{};}catch{}
 event.waitUntil(self.registration.showNotification(data.title||'Новая передача товаров',{
  body:data.body||'Откройте раздел «Передачи».',
  icon:'/icon-192-v2.png',
  tag:data.tag||'branch-transfer',
 }));
});

self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const client=clients.find(item=>new URL(item.url).origin===self.location.origin);
  if(client){
   client.postMessage({type:'open-branch-transfers'});
   await client.focus();
  }else await self.clients.openWindow('/?page=transfers');
 })());
});
