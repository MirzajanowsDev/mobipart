import {createClient} from 'npm:@supabase/supabase-js@2.117.2';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info, x-mobipart-branch'};
function staffAuthError(error:{code?:string;message?:string},fallback:string){
 if(error.code==='email_exists'||error.code==='user_already_exists')return 'Этот логин уже зарегистрирован. Нажмите «Добавить существующего по логину».';
 if(error.code==='weak_password'||/password.*(short|least|length|weak)/i.test(error.message||''))return 'Пароль не соответствует требованиям сервера: '+(error.message||'используйте более длинный пароль.');
 if(error.code==='email_address_invalid'||error.code==='validation_failed')return 'Проверьте email и пароль: '+(error.message||'некорректные данные.');
 return fallback;
}
Deno.serve(async(req:Request)=>{
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
 if(req.method==='OPTIONS')return reply({});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 const url=Deno.env.get('SUPABASE_URL')!,key=Deno.env.get('SUPABASE_ANON_KEY')!;
 const jwt=(req.headers.get('Authorization')||'').replace(/^Bearer /,'');
 const client=createClient(url,key,{global:{headers:{Authorization:`Bearer ${jwt}`,'x-mobipart-branch':req.headers.get('x-mobipart-branch')||''}},auth:{persistSession:false}});
 const {data:auth,error:authError}=await client.auth.getUser(jwt);
 if(authError||!auth.user)return reply({error:'Войдите в аккаунт'},401);
 let body:any;try{body=await req.json();}catch{return reply({error:'Некорректный запрос'},400);}
 let staff:any[]=[];
 if(body.action==='self'){
  const check=createClient(url,key,{auth:{persistSession:false}});
  const verified=await check.auth.signInWithPassword({email:auth.user.email!,password:String(body.oldPassword||'')});
  if(verified.error||verified.data.user?.id!==auth.user.id)return reply({error:'Текущий пароль неверен'},403);
  await check.auth.signOut({scope:'local'});
 }else{const r=await client.rpc('store_staff',{p_action:'list'});if(r.error)return reply({error:'Требуются права администратора'},403);staff=r.data;}
 const service=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
 const password=String(body.password||'');
 if(password.length<4||password.length>16)return reply({error:'Пароль должен содержать от 4 до 16 символов'},400);
 // Password screening sends only a SHA-1 prefix to the public k-anonymity API.
 try{
  const digest=await crypto.subtle.digest('SHA-1',new TextEncoder().encode(password));
  const hash=Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join('').toUpperCase();
  const response=await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0,5)}`,{headers:{'Add-Padding':'true'},signal:AbortSignal.timeout(6000)});
  if(!response.ok)throw Error('unavailable');
  if((await response.text()).split('\n').some(x=>x.split(':')[0]===hash.slice(5)))return reply({error:'Этот пароль встречается в утечках. Используйте другой.'},400);
 }catch{return reply({error:'Не удалось проверить безопасность пароля. Повторите позже.'},503);}
 if(body.action==='self'){
  const {error}=await service.auth.admin.updateUserById(auth.user.id,{password});
  return error?reply({error:'Не удалось изменить пароль'},400):reply({ok:true});
 }
 if(body.action==='create'){
  const login=String(body.login||'').trim().toLowerCase(),legacyEmail=String(body.email||'').trim().toLowerCase(),role=body.role==='MANAGER'?'MANAGER':'CASHIER';
  if(body.login!==undefined&&!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(login))return reply({error:'Логин: 3–32 символа, a–z, 0–9, _ . -'},400);
  const email=body.login===undefined?legacyEmail:login+'@store-login.invalid';
  if(body.login!==undefined){const existing=await service.rpc('store_login_email',{p_login:login});if(existing.error)return reply({error:'Не удалось проверить логин'},503);if(existing.data)return reply({error:'Этот логин уже зарегистрирован. Нажмите «Добавить существующего по логину».'},409);}
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return reply({error:'Проверьте email'},400);
  const {data,error}=await service.auth.admin.createUser({email,password,email_confirm:true});
  if(error||!data.user)return reply({error:error?staffAuthError(error,'Не удалось создать пользователя. Повторите попытку.'):'Не удалось создать пользователя. Повторите попытку.'},400);
  const registered=await service.rpc('store_register_login',{p_user:data.user.id,p_login:body.login===undefined?null:login});if(registered.error){await service.auth.admin.deleteUser(data.user.id);return reply({error:'Логин уже занят или не удалось сохранить аккаунт'},409);}
  const linked=await client.rpc('store_staff',{p_action:'add',p_user:data.user.id,p_role:role});
  if(linked.error){await service.auth.admin.deleteUser(data.user.id);return reply({error:linked.error.message==='ALREADY_MEMBER'?'Пользователь уже привязан к магазину.':linked.error.message==='ADMIN_REQUIRED'?'Ваши права администратора изменились. Обновите приложение.':'Не удалось назначить доступ к магазину. Повторите попытку.'},409);}
  return reply({staff:linked.data});
 }
 if(body.action==='password'){
  const target=(staff as {id:string;role:string}[]).find(x=>x.id===body.userId);
  if(!target||target.role==='OWNER'||target.id===auth.user.id)return reply({error:'Нельзя изменить пароль этого аккаунта'},403);
  const {error}=await service.auth.admin.updateUserById(target.id,{password});
  if(error)return reply({error:'Не удалось изменить пароль'},400);
  return reply({ok:true});
 }
 return reply({error:'Неизвестное действие'},400);
});
