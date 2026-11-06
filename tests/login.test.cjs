const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function harness({email='staff@store-login.invalid',badPassword=false,lookupError=false}={}){
 let handler;const calls=[];
 const service={rpc:async(name,args)=>{calls.push({name,args});return {data:email,error:lookupError?{}:null};}};
 const caller={auth:{signInWithPassword:async(input)=>{calls.push(input);return {data:{session:badPassword?null:{access_token:'access',refresh_token:'refresh',user:{email}}},error:badPassword?{}:null};}}};
 const source=fs.readFileSync('supabase/functions/store-login/index.ts','utf8'),code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(code,{exports:{},require:()=>({createClient:(_url,key)=>key==='service'?service:caller}),Deno:{env:{get:name=>({SUPABASE_URL:'https://example.test',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service'})[name]},serve:fn=>{handler=fn;}},Response});
 return {calls,request:async(login=' STAFF ',password='secret')=>{const r=await handler(new Request('https://example.test',{method:'POST',body:JSON.stringify({login,password})}));return {status:r.status,body:await r.json()};}};
}
test('login is normalized, resolved on the server and returns only session tokens',async()=>{const h=harness(),r=await h.request();a.equal(r.status,200);a.deepEqual(r.body,{access_token:'access',refresh_token:'refresh'});a.equal(h.calls[0].args.p_login,'staff');a.equal(h.calls[1].email,'staff@store-login.invalid');});
test('unknown login and wrong password have the same error',async()=>{const missing=await harness({email:null}).request(),wrong=await harness({badPassword:true}).request();a.equal(missing.status,401);a.deepEqual(missing,wrong);});
test('email cannot be submitted as a login',async()=>{const h=harness(),r=await h.request('staff@example.test');a.equal(r.status,401);a.equal(h.calls.length,0);});
test('lookup outage does not get reported as wrong credentials',async()=>{const r=await harness({lookupError:true}).request();a.equal(r.status,503);});
