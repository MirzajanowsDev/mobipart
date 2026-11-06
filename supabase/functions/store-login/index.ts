import {createClient} from 'npm:@supabase/supabase-js@2.117.2';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info'};
Deno.serve(async(req:Request)=>{
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
 if(req.method==='OPTIONS')return reply({});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 let body;try{body=await req.json();}catch{return reply({error:'Некорректный запрос'},400);}
 const login=String(body.login||'').trim().toLowerCase(),password=String(body.password||'');
 if(!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(login)||!password||password.length>256)return reply({error:'Неверный логин или пароль'},401);
 const url=Deno.env.get('SUPABASE_URL')!;
 const service=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
 const {data:email,error:lookupError}=await service.rpc('store_login_email',{p_login:login});
 if(lookupError)return reply({error:'Не удалось войти. Повторите позже.'},503);
 const client=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{auth:{persistSession:false}});
 // Missing accounts use the same Auth endpoint and generic error response.
 const {data,error}=await client.auth.signInWithPassword({email:email||'missing-login@store-login.invalid',password});
 if(error||!data.session||!email)return reply({error:'Неверный логин или пароль'},401);
 return reply({access_token:data.session.access_token,refresh_token:data.session.refresh_token});
});
