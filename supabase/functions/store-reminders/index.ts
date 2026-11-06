import {createClient} from 'npm:@supabase/supabase-js@2.117.2';
Deno.serve(async(req:Request)=>{
 if(req.method!=='POST'||!req.headers.get('x-schedule-key'))return new Response('Unauthorized',{status:401});
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
 const {data:jobs,error}=await db.rpc('claim_store_reminders',{p_key:req.headers.get('x-schedule-key')});
 if(error)return new Response('Unauthorized',{status:401});
 let accepted=0;
 await Promise.all((jobs||[]).map(async(job:any)=>{
  let status='unknown',provider:string|null=null,code:string|null='NETWORK_UNCERTAIN';
  try{
   const response=await fetch(`https://graph.facebook.com/${job.apiVersion}/${job.phoneId}/messages`,{
    method:'POST',headers:{Authorization:`Bearer ${job.token}`,'Content-Type':'application/json'},signal:AbortSignal.timeout(20000),
    body:JSON.stringify({messaging_product:'whatsapp',to:job.to.replace(/^\+/,''),type:'template',template:{name:job.template,language:{code:job.language},components:[{type:'body',parameters:job.parameters.map((text:string)=>({type:'text',text}))}]}})
   });
   const result=await response.json();
   if(response.ok&&result.messages?.[0]?.id){status='accepted';provider=result.messages[0].id;code=null;accepted++;}
   else{status=response.status>=500?'unknown':'failed';code=String(result.error?.code||response.status);}
  }catch{/* Unknown outcome must never automatically resend the same day's reminder. */}
  await db.rpc('finish_store_reminder',{p_id:job.id,p_status:status,p_provider:provider,p_error:code});
 }));
 return Response.json({processed:jobs?.length||0,accepted});
});
