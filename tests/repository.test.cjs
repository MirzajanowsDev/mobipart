const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const root=path.resolve(__dirname,'..');
function compile(name,requireFn){
 const source=fs.readFileSync(path.join(root,'src',name+'.ts'),'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const module={exports:{}};
 vm.runInNewContext(code,{module,exports:module.exports,require:requireFn,console,URL,Date,JSON,Promise},{filename:name+'.ts'});
 return module.exports;
}
const {reuseStore}=compile('syncState',()=>{throw Error('Unexpected import');});
function store(){return {version:1,name:'Магазин',products:[{id:'a',name:'Товар A',code:'',category:'',price:100,cost:50,stock:10,minimum:1},{id:'b',name:'Товар B',code:'',category:'',price:200,cost:70,stock:5,minimum:1}],contacts:[],debts:[],movements:[],processed:[],activity:[]};}
function context(payload=store(),role='admin',revision='2026-09-30T00:00:00.000Z'){return {orgId:'11111111-1111-1111-1111-111111111111',role,payload,updatedAt:revision};}
const clone=value=>JSON.parse(JSON.stringify(value));
function harness(responses,persisted){
 const state={user:'alice',calls:[],writes:[],cache:persisted?.cache||new Map(),syncCache:persisted?.syncCache||new Map(),opens:0,closed:0,initialized:false,failInit:false};
 const db={execAsync:async sql=>{if(sql.startsWith('PRAGMA')){await Promise.resolve();if(state.failInit){state.failInit=false;throw Error('schema init failed');}state.initialized=true;}if(sql.startsWith('DELETE')){state.cache.clear();state.syncCache.clear();}},closeAsync:async()=>{state.closed++;},getAllAsync:async()=>{assert.equal(state.initialized,true);return [];},runAsync:async(sql,...args)=>{state.writes.push(sql);const cache=sql.includes('sync_cache')?state.syncCache:state.cache;if(sql.startsWith('INSERT INTO'))cache.set(args[0],{body:args[1],at:args[2]});if(sql.startsWith('UPDATE')){const row=cache.get(args[1]);if(row)row.at=args[0];}},getFirstAsync:async(sql,user)=>(sql.includes('sync_cache')?state.syncCache:state.cache).get(user)||null};
 const supabase={auth:{getSession:async()=>({data:{session:{user:{id:state.user}}}})},rpc:async(name,args)=>{state.calls.push({name,args});const response=responses.shift();if(!response)throw Error('Unexpected RPC');return typeof response==='function'?response(state):clone(response);}};
 const repo=compile('repository',name=>{if(name==='react-native')return {Platform:{OS:'android'}};if(name==='expo-sqlite')return {openDatabaseAsync:async()=>{state.opens++;await Promise.resolve();return db;}};if(name==='expo-file-system')return {File:class{}};if(name==='expo-crypto')return {randomUUID:()=> 'test-operation'};if(name==='./supabase')return {supabase};if(name==='./branchSelection')return {selectedBranchId:()=> '11111111-1111-1111-1111-111111111111'};if(name==='./syncState')return {reuseStore};if(name==='./cacheCipher')return {sealSnapshot:async(user,body)=>user+':'+Buffer.from(body).toString('base64'),openSnapshot:async(user,body)=>{if(!body.startsWith(user+':'))throw Error('Invalid cache');return Buffer.from(body.slice(user.length+1),'base64').toString();}};if(name==='./photoCache')return {clearPhotoCache:async()=>{}};if(name==='./photoBytes')return {jpegDataBytes:()=>new Uint8Array()};throw Error('Unexpected import '+name);});
 return {repo,state};
}
function unchanged(c){return {data:{unchanged:true,orgId:c.orgId,role:c.role,updatedAt:c.updatedAt,activityId:0},error:null};}
test('concurrent startup opens SQLite once and waits for schema initialization',async()=>{
 const {repo,state}=harness([]);await Promise.all(Array.from({length:12},()=>repo.pendingOperations()));assert.equal(state.opens,1);
});
test('failed schema initialization closes the handle and permits a clean retry',async()=>{
 const {repo,state}=harness([]);state.failInit=true;await assert.rejects(()=>repo.pendingOperations(),/schema init failed/);assert.equal(state.closed,1);await repo.pendingOperations();assert.equal(state.opens,2);
});
test('unchanged version keeps the store and sends only revision arguments',async()=>{
 const c=context();const {repo,state}=harness([{data:c,error:null},unchanged(c)]);
 const before=await repo.load(),after=await repo.load();assert.equal(after,before);assert.equal(after.products,before.products);
 assert.equal(state.calls[1].name,'get_store_crm_if_changed');assert.equal(state.calls[1].args.p_updated_at,c.updatedAt);
 assert.equal(state.calls[1].args.p_org_id,c.orgId);assert.equal(state.calls[1].args.p_role,'admin');assert.equal(state.writes.filter(x=>x.startsWith('INSERT INTO cache')).length,1);assert.equal(state.writes.filter(x=>x.startsWith('INSERT INTO sync_cache')).length,1);assert.ok(state.writes.includes('UPDATE cache SET at=? WHERE user=?'));
});
test('changed snapshot replaces one product and preserves other rows',async()=>{
 const c=context(),next=clone(c);next.updatedAt='2026-09-30T00:01:00.000Z';next.payload.products[0].stock=9;
 const {repo}=harness([{data:c,error:null},{data:next,error:null}]);const before=await repo.load(),after=await repo.load();
 assert.notEqual(after,before);assert.notEqual(after.products[0],before.products[0]);assert.equal(after.products[1],before.products[1]);assert.equal(before.products[0].stock,10);assert.equal(after.products[0].stock,9);
});
test('role downgrade does not reuse privileged rows',async()=>{
 const c=context(),next=clone(c);next.role='user';for(const p of next.payload.products)p.cost=0;
 const {repo}=harness([{data:c,error:null},{data:next,error:null}]);const before=await repo.load(),after=await repo.load();assert.equal(repo.role(),'user');assert.equal(after.products[0].cost,0);assert.notEqual(after.products[0],before.products[0]);
});
test('a different account never sends another account revision',async()=>{
 const c=context();const {repo,state}=harness([{data:c,error:null},{data:context(store(),'user'),error:null}]);await repo.load();state.user='bob';await repo.load();assert.equal(Object.keys(state.calls[1].args).length,0);
});
test('server without conditional RPC falls back to full fetch',async()=>{
 const {repo,state}=harness([{data:null,error:{code:'PGRST202',message:'missing function'}},{data:context(),error:null}]);assert.equal((await repo.load()).products.length,2);assert.equal(state.calls[1].name,'get_store_crm_context');
});
test('revoked membership cannot fall back to cached data',async()=>{
 const {repo}=harness([{data:context(),error:null},{data:null,error:{code:'P0001',message:'MEMBERSHIP_REQUIRED'}}]);await repo.load();await assert.rejects(()=>repo.load(),/Доступ к магазину отключён/);
});
test('network failure uses redacted cache and reconnect requires full state',async()=>{
 const c=context();const {repo,state}=harness([{data:c,error:null},{data:null,error:{message:'Network request failed'}},{data:c,error:null}]);await repo.load();const offline=await repo.load();assert.equal(repo.connection().offline,true);assert.equal(repo.role(),'user');assert.equal(offline.products[0].cost,0);await repo.load();assert.equal(repo.connection().offline,false);assert.equal(Object.keys(state.calls[2].args).length,0);assert.equal(repo.role(),'admin');
});
test('same JSON snapshot preserves all collections',()=>{const before=store();assert.equal(reuseStore(before,clone(before)),before);});
test('restart reuses persisted snapshot after authenticated unchanged reply',async()=>{
 const c=context();const first=harness([{data:c,error:null}]);await first.repo.load();
 const second=harness([unchanged(c)],first.state);
 assert.equal(second.repo.context(),undefined);
 const result=await second.repo.load();assert.equal(result.products[0].cost,50);assert.equal(second.repo.role(),'admin');
 assert.equal(second.state.calls.length,1);assert.equal(second.state.calls[0].args.p_updated_at,c.updatedAt);
 assert.equal(second.state.writes.filter(sql=>sql.startsWith('INSERT')).length,0);
});
test('parallel refresh requests download only one snapshot',async()=>{
 const {repo,state}=harness([{data:context(),error:null}]);
 const results=await Promise.all(Array.from({length:8},()=>repo.load()));assert.equal(state.calls.length,1);assert.ok(results.every(result=>result===results[0]));
});
test('restart with role downgrade replaces persisted privileged data',async()=>{
 const c=context(),first=harness([{data:c,error:null}]);await first.repo.load();
 const next=clone(c);next.role='user';next.payload.products.forEach(p=>p.cost=0);
 const second=harness([{data:next,error:null}],first.state);const result=await second.repo.load();
 assert.equal(second.repo.role(),'user');assert.equal(result.products[0].cost,0);assert.equal(second.state.calls[0].args.p_role,'admin');
});
test('network failure after restart never exposes full cached admin snapshot',async()=>{
 const first=harness([{data:context(),error:null}]);await first.repo.load();
 const second=harness([{data:null,error:{message:'Network request failed'}}],first.state);const result=await second.repo.load();
 assert.equal(second.repo.role(),'user');assert.equal(result.products[0].cost,0);assert.equal(second.repo.connection().offline,true);
});
test('restart with another account does not reuse saved revision',async()=>{
 const first=harness([{data:context(),error:null}]);await first.repo.load();
 const second=harness([{data:context(store(),'user'),error:null}],first.state);second.state.user='bob';await second.repo.load();
 assert.equal(Object.keys(second.state.calls[0].args).length,0);
});
test('corrupt persisted snapshot falls back to fresh data',async()=>{
 const first=harness([{data:context(),error:null}]);await first.repo.load();first.state.syncCache.get('alice').body='corrupt';
 const second=harness([{data:context(),error:null}],first.state);assert.equal((await second.repo.load()).products.length,2);assert.equal(Object.keys(second.state.calls[0].args).length,0);
});
test('logout clears persistent snapshots and ignores a delayed refresh',async()=>{
 let finish;const deferred=new Promise(resolve=>{finish=resolve;});const {repo,state}=harness([()=>deferred]);
 const loading=repo.load();while(!state.calls.length)await new Promise(resolve=>setImmediate(resolve));await repo.clearLocal();finish({data:context(),error:null});
 await assert.rejects(()=>loading,/Аккаунт изменился/);assert.equal(repo.context(),undefined);assert.equal(state.syncCache.size,0);assert.equal(state.cache.size,0);
});
test('removed products disappear and reordered products follow server order',()=>{const before=store(),after=clone(before);after.products.reverse();const reordered=reuseStore(before,after);assert.equal(reordered.products[0],before.products[1]);after.products.splice(0,1);const removed=reuseStore(before,after);assert.equal(removed.products.length,1);assert.equal(removed.products[0],before.products[0]);});
test('changed audit rows and removed optional fields are not retained',()=>{const before=store();before.products[0].photoUri='old';before.activity=[{id:1,action:'Создан'}];const after=clone(before);delete after.products[0].photoUri;after.activity[0].action='Изменён';const result=reuseStore(before,after);assert.equal(result.products[0].photoUri,undefined);assert.equal(result.activity[0].action,'Изменён');assert.equal(before.activity[0].action,'Создан');});
function photoHarness(disk=new Map()){
 const state={user:'alice',signed:0,downloaded:0,released:0};
 const photo=compile('photoCache',name=>{
  if(name==='expo-crypto')return {CryptoDigestAlgorithm:{SHA256:'sha256'},digestStringAsync:async(_,value)=>require('node:crypto').createHash('sha256').update(value).digest('hex')};
  if(name==='./supabase')return {supabase:{auth:{getSession:async()=>({data:{session:state.user?{user:{id:state.user}}:null}})},storage:{from:()=>({createSignedUrl:async path=>{state.signed++;return {data:{signedUrl:'https://photo/'+path}};}})}}};
  if(name==='./photoDisk')return {readPhoto:async key=>disk.get(key),writePhoto:async(key,url)=>{state.downloaded++;const local='local:'+url;disk.set(key,local);return local;},releasePhoto:()=>{state.released++;},clearPhotos:async()=>disk.clear()};
  throw Error('Unexpected import '+name);
 });return {photo,state,disk};
}
test('photo mounts share one download and remount uses persistent bytes',async()=>{
 const {photo,state}=photoHarness();const handles=await Promise.all(Array.from({length:10},()=>photo.cachedProductPhoto('storage://org/product/photo.jpg')));
 assert.equal(state.signed,1);assert.equal(state.downloaded,1);handles.forEach(handle=>handle.release());assert.equal(state.released,1);
 const next=await photo.cachedProductPhoto('storage://org/product/photo.jpg');assert.equal(next.uri,handles[0].uri);next.release();assert.equal(state.signed,1);assert.equal(state.downloaded,1);
});
test('photo survives restart but another user and changed photo download separately',async()=>{
 const first=photoHarness();(await first.photo.cachedProductPhoto('storage://org/product/old.jpg')).release();
 const next=photoHarness(first.disk);(await next.photo.cachedProductPhoto('storage://org/product/old.jpg')).release();assert.equal(next.state.downloaded,0);
 next.state.user='bob';(await next.photo.cachedProductPhoto('storage://org/product/old.jpg')).release();assert.equal(next.state.downloaded,1);
 (await next.photo.cachedProductPhoto('storage://org/product/new.jpg')).release();assert.equal(next.state.downloaded,2);
 next.state.user=null;await assert.rejects(()=>next.photo.cachedProductPhoto('storage://org/product/new.jpg'),/Войдите/);
});
test('Android photo download keeps the final file and existing photos above 80 MB',async()=>{
 const old='documents:/mobipart-product-photo-cache/old.jpg',files=new Map([[old,100*1024*1024]]);
 class File{
  constructor(dir,name){this.uri=dir.uri+'/'+name;}
  get exists(){return files.has(this.uri);}get size(){return files.get(this.uri)||0;}get modificationTime(){return 1;}
  delete(){files.delete(this.uri);}move(target){files.set(target.uri,this.size);files.delete(this.uri);this.uri=target.uri;}
  static async downloadFileAsync(_,file){files.set(file.uri,32);return file;}
 }
 class Directory{constructor(root,name){this.uri=root+'/'+name;}create(){}list(){return Array.from(files.keys(),uri=>new File(this,uri.slice(uri.lastIndexOf('/')+1)));}get exists(){return true;}delete(){files.clear();}}
 const disk=compile('photoDisk',name=>{if(name==='expo-file-system')return {Directory,File,Paths:{cache:'cache:',document:'documents:'}};if(name==='expo-crypto')return {randomUUID:()=> 'download'};throw Error(name);});
 const saved=await disk.writePhoto('photo','https://example/photo.jpg');assert.equal(files.get(saved),32);assert.equal(await disk.readPhoto('photo'),saved);assert.equal(await disk.readPhoto('old'),old);assert.equal(files.get(old),100*1024*1024);assert.equal(files.size,2);
});

test('an employee sees saved categories and an explicitly emptied list on refresh',async()=>{
 const c=context(store(),'user');
 const renamed=clone(c);
 renamed.updatedAt='2026-09-30T00:01:00.000Z';
 renamed.payload.catalogCategories=[{id:'usb',name:'Провода',words:['кабель']}];
 const emptied=clone(renamed);
 emptied.updatedAt='2026-09-30T00:02:00.000Z';
 emptied.payload.catalogCategories=[];
 const {repo}=harness([c,renamed,emptied].map(data=>({data,error:null})));
 assert.equal((await repo.load()).catalogCategories,undefined);
 assert.equal((await repo.load()).catalogCategories[0].name,'Провода');
 assert.equal((await repo.load()).catalogCategories.length,0);
});
