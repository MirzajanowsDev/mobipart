const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
function compile(name,requireFn){
 const source=fs.readFileSync(path.join(__dirname,'../src',name+'.ts'),'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const module={exports:{}};
 vm.runInNewContext(code,{module,exports:module.exports,require:requireFn,Date,Promise,Map},{filename:name+'.ts'});
 return module.exports;
}
function cacheHarness(disk=new Map()){
 const state={user:'alice',signed:0,downloads:0,released:[]};
 const api=compile('photoCache',name=>{
  if(name==='expo-crypto')return {CryptoDigestAlgorithm:{SHA256:'sha256'},digestStringAsync:async(_,text)=>text};
  if(name==='./supabase')return {supabase:{auth:{getSession:async()=>({data:{session:state.user?{user:{id:state.user}}:null}})},storage:{from:()=>({createSignedUrl:async uri=>{state.signed++;return {data:{signedUrl:'https://photo/'+uri}};}})}}};
  if(name==='./photoDisk')return {readPhoto:async key=>disk.get(key),writePhoto:async(key)=>{state.downloads++;const uri='local:'+key;disk.set(key,uri);return uri;},releasePhoto:uri=>state.released.push(uri),clearPhotos:async()=>disk.clear()};
  throw Error('Unexpected import '+name);
 });return {api,state,disk};
}
test('catalog, cart and animation share one concurrent photo download; remount and restart reuse disk',async()=>{
 const {api,state,disk}=cacheHarness();
 const photos=await Promise.all(Array.from({length:12},()=>api.cachedProductPhoto('storage://shop/product/photo.jpg')));
 assert.equal(state.signed,1);assert.equal(state.downloads,1);
 for(const photo of photos)photo.release();
 const reopened=await api.cachedProductPhoto('storage://shop/product/photo.jpg');reopened.release();
 assert.equal(state.downloads,1);assert.equal(state.signed,1);
 const restart=cacheHarness(disk),persisted=await restart.api.cachedProductPhoto('storage://shop/product/photo.jpg');persisted.release();
 assert.equal(restart.state.downloads,0);assert.equal(restart.state.signed,0);
});
test('different accounts and changed photo paths cannot reuse another cached photo',async()=>{
 const {api,state}=cacheHarness();
 (await api.cachedProductPhoto('storage://shop/product/old.jpg')).release();
 (await api.cachedProductPhoto('storage://shop/product/new.jpg')).release();
 state.user='bob';(await api.cachedProductPhoto('storage://shop/product/old.jpg')).release();
 assert.equal(state.downloads,3);
 state.user=null;await assert.rejects(()=>api.cachedProductPhoto('storage://shop/product/old.jpg'),/Войдите/);
});
test('actual cart photo hook shares cached downloads and releases images after unmount',async()=>{
 const {api,state}=cacheHarness(),cleanups=[];
 const source=fs.readFileSync(path.join(__dirname,'../src/CartWidget.tsx'),'utf8')+'\nexport {useResolvedUri};';
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
 const module={exports:{}};
 vm.runInNewContext(code,{module,exports:module.exports,require:name=>{
  if(name==='react')return {useState:()=>[undefined,()=>{}],useEffect:effect=>cleanups.push(effect())};
  if(name==='./photoCache')return {cachedProductPhoto:api.cachedProductPhoto};
  if(name==='./supabase')throw Error('Cart must use the shared cache');
  return {};
 },setInterval:()=>{throw Error('Cart must not refresh photo URLs on a timer');}},{filename:'CartWidget.tsx'});
 for(let i=0;i<12;i++)module.exports.useResolvedUri('storage://shop/product/photo.jpg');
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(state.downloads,1);assert.equal(state.signed,1);
 for(const cleanup of cleanups)cleanup();
 assert.equal(state.released.length,1);
 module.exports.useResolvedUri('storage://shop/product/photo.jpg');
 await new Promise(resolve=>setImmediate(resolve));
 cleanups.at(-1)();assert.equal(state.downloads,1);assert.equal(state.signed,1);
});
test('native cache migrates existing photos to documents without downloading and clears both locations',async()=>{
 const files=new Map([['cache/mobipart-product-photo-cache/photo.jpg',100]]),directories=new Set(['cache/mobipart-product-photo-cache']);let downloads=0;
 class Directory{constructor(parent,name){this.uri=parent+'/'+name;}get exists(){return directories.has(this.uri);}create(){directories.add(this.uri);}delete(){directories.delete(this.uri);for(const key of files.keys())if(key.startsWith(this.uri+'/'))files.delete(key);}}
 class File{constructor(parent,name){this.uri=parent.uri+'/'+name;}get exists(){return files.has(this.uri);}get size(){return files.get(this.uri)||0;}delete(){files.delete(this.uri);}move(target){files.set(target.uri,this.size);files.delete(this.uri);this.uri=target.uri;}static async downloadFileAsync(){downloads++;}}
 const api=compile('photoDisk',name=>name==='expo-file-system'?{Directory,File,Paths:{document:'documents',cache:'cache'}}:{randomUUID:()=> 'temporary'});
 assert.equal(await api.readPhoto('photo'),'documents/mobipart-product-photo-cache/photo.jpg');
 assert.equal(await api.readPhoto('photo'),'documents/mobipart-product-photo-cache/photo.jpg');
 assert.equal(downloads,0);assert.equal(files.has('cache/mobipart-product-photo-cache/photo.jpg'),false);
 await api.clearPhotos();assert.equal(files.size,0);assert.equal(directories.size,0);
});
