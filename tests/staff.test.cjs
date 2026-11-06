const {test}=require('node:test');
const a=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const {webcrypto}=require('node:crypto');
function harness(options={}){
 let handler;const calls=[];
 const caller={auth:{getUser:async()=>options.unauthorized?{data:{user:null},error:{}}:{data:{user:{id:'admin',email:'admin@example.test'}},error:null}},rpc:async(name,args)=>{
  calls.push({name,args});if(args.p_action==='list')return options.user?{data:null,error:{message:'ADMIN_REQUIRED'}}:{data:[],error:null};
  return {data:[{id:'new-user',email:'new@example.test',role:args.p_role}],error:options.linkError||null};
 }};
 const service={rpc:async(name,args)=>{calls.push({name,args});return {data:name==='store_login_email'?(options.existingLogin?'existing@store-login.invalid':null):null,error:options.registerError&&name==='store_register_login'?{message:'duplicate'}:null};},auth:{admin:{createUser:async input=>{calls.push({create:input});return options.createError?{data:{user:null},error:options.createError}:{data:{user:{id:'new-user'}},error:null};},deleteUser:async id=>{calls.push({delete:id});return {error:null};}}}};
 const source=fs.readFileSync(path.join(__dirname,'../supabase/functions/store-staff/index.ts'),'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(code,{exports:{},require:()=>({createClient:(_url,key)=>key==='service'?service:caller}),Deno:{env:{get:name=>({SUPABASE_URL:'https://example.test',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service'})[name]},serve:fn=>{handler=fn;}},Response,crypto:webcrypto,TextEncoder,Uint8Array,AbortSignal,fetch:async()=>new Response('UNRELATEDHASH:0\n')});
 return {calls,request:async(body)=>{const response=await handler(new Request('https://example.test/staff',{method:'POST',headers:{Authorization:'Bearer test-token','Content-Type':'application/json'},body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};}};
}
const body={action:'create',email:' New@Example.Test ',password:'A4example_928',role:'MANAGER'};

test('new employee uses unique normalized login with an internal Auth address',async()=>{
 const h=harness(),r=await h.request({...body,email:undefined,login:' Seller_2 '});a.equal(r.status,200);
 a.equal(h.calls.find(c=>c.create).create.email,'seller_2@store-login.invalid');a.equal(h.calls.find(c=>c.name==='store_register_login').args.p_login,'seller_2');
});
test('duplicate login never creates or deletes another account',async()=>{
 const h=harness({existingLogin:true}),r=await h.request({...body,login:'seller_2'});a.equal(r.status,409);a.equal(h.calls.some(c=>c.create||c.delete),false);
});
test('concurrent login conflict rolls back only newly created Auth user',async()=>{
 const h=harness({registerError:true}),r=await h.request({...body,login:'seller_2'});a.equal(r.status,409);a.equal(h.calls.find(c=>c.delete).delete,'new-user');a.equal(h.calls.some(c=>c.args?.p_action==='add'),false);
});
test('admin creates another employee with normalized email and selected role',async()=>{
 const h=harness(),r=await h.request(body);a.equal(r.status,200);a.equal(r.body.staff[0].role,'MANAGER');
 a.equal(h.calls.find(c=>c.create).create.email,'new@example.test');a.equal(h.calls.find(c=>c.args?.p_action==='add').args.p_role,'MANAGER');
});
test('ordinary user cannot create employees',async()=>{
 const h=harness({user:true}),r=await h.request(body);a.equal(r.status,403);a.equal(h.calls.some(c=>c.create),false);
});
test('unauthorized caller cannot create employees',async()=>{
 const h=harness({unauthorized:true}),r=await h.request(body);a.equal(r.status,401);a.equal(h.calls.length,0);
});
test('existing email returns reinvite instructions without changing the account',async()=>{
 const h=harness({createError:{code:'email_exists',message:'Already registered'}}),r=await h.request(body);
 a.equal(r.status,400);a.match(r.body.error,/Добавить существующего/);a.equal(h.calls.some(c=>c.delete),false);a.equal(h.calls.some(c=>c.args?.p_action==='add'),false);
});
test('server password requirements are not reported as duplicate email',async()=>{
 const h=harness({createError:{code:'weak_password',message:'Password should be at least 6 characters'}}),r=await h.request(body);
 a.equal(r.status,400);a.match(r.body.error,/Password should be at least 6/);a.doesNotMatch(r.body.error,/email уже/);
});
test('membership rejection rolls back only the newly created Auth account',async()=>{
 const h=harness({linkError:{message:'ADMIN_REQUIRED'}}),r=await h.request(body);
 a.equal(r.status,409);a.match(r.body.error,/права администратора/);a.equal(h.calls.find(c=>c.delete).delete,'new-user');
});
