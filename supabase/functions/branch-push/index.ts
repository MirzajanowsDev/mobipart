import {buildPushPayload,type PushSubscription} from 'npm:@block65/webcrypto-web-push@2.0.0';

const endpoint=Deno.env.get('SUPABASE_URL');
const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

function rpc(name:string,body:object){
 return fetch(endpoint+'/rest/v1/rpc/'+name,{
  method:'POST',headers:{apikey:serviceKey!,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},
  body:JSON.stringify(body),
 });
}

function allowedEndpoint(value:string){
 const url=new URL(value);
 const allowed=['push.apple.com','fcm.googleapis.com','push.services.mozilla.com','notify.windows.com'];
 return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&
  allowed.some(host=>url.hostname===host||url.hostname.endsWith('.'+host));
}

Deno.serve(async req=>{
 if(req.method!=='POST')return new Response(null,{status:405});
 const token=req.headers.get('X-Mobipart-Push-Token')||'';
 if(!/^[a-f0-9]{64}$/.test(token))return new Response(null,{status:401});
 if(!endpoint||!serviceKey)return new Response(null,{status:503});
 const length=Number(req.headers.get('Content-Length'));
 if(!Number.isInteger(length)||length<1||length>256)return new Response(null,{status:400});
 let transferId:string;
 try{transferId=(await req.json()).transferId;}catch{return new Response(null,{status:400});}
 if(typeof transferId!=='string'||!/^[a-f0-9-]{36}$/.test(transferId))return new Response(null,{status:400});

 const response=await rpc('branch_push_dispatch',{p_token:token,p_transfer_id:transferId});
 if(!response.ok)return new Response(null,{status:403});
 const transfer=await response.json();
 if(!transfer?.targets?.length)return new Response(null,{status:204});
 if(!transfer.publicKey||!transfer.privateKey)return new Response(null,{status:503});
 const message={
  data:JSON.stringify({title:'Новая передача товаров',body:transfer.number+' · '+transfer.from,tag:'branch-transfer-'+transfer.id}),
  options:{ttl:86400},
 };
 const vapid={subject:'https://mobipart.mobipart93.workers.dev',publicKey:transfer.publicKey,privateKey:transfer.privateKey};
 const targets=transfer.targets as PushSubscription[],expired:string[]=[];
 let sent=0,failed=0;
 for(let i=0;i<targets.length;i+=10){
  await Promise.all(targets.slice(i,i+10).map(async subscription=>{
   try{
    if(!allowedEndpoint(subscription.endpoint))return;
    const payload=await buildPushPayload(message,subscription,vapid);
    const result=await fetch(subscription.endpoint,{...payload,redirect:'error',signal:AbortSignal.timeout(6000)});
    if(result.status===404||result.status===410)expired.push(subscription.endpoint);
    else if(result.ok)sent++;
    else failed++;
   }catch{failed++;}
  }));
 }
 if(expired.length)await rpc('branch_push_prune',{p_endpoints:expired});
 return Response.json({sent,expired:expired.length,failed},{status:failed&&!sent?502:200});
});
