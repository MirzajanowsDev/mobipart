const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createBackup,exportLatest}=require('../desktop/localBackup.cjs');
const org='11111111-1111-1111-1111-111111111111';
test('incremental copies preserve previous data and reconstruct latest state',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'crm-backup-test-'));
 try{
  const first={version:1,name:'Магазин',products:[{id:'1',name:'A',stock:1},{id:'2',name:'B',stock:2}],movements:[]};
  assert.equal((await createBackup(root,org,first)).created,true);
  const dir=path.join(root,'CRM-backup-'+org),before=(await fs.readdir(path.join(dir,'data'))).sort();
  assert.equal((await createBackup(root,org,first)).created,false);
  const next={...first,products:[{...first.products[0],stock:2},first.products[1]]};
  assert.equal((await createBackup(root,org,next)).created,true);
  const after=await fs.readdir(path.join(dir,'data'));assert.equal(after.length,before.length+1);
  for(const f of before)assert.ok(after.includes(f));
  assert.equal((await fs.readdir(dir)).filter(x=>x.startsWith('snapshot-')).length,2);
  assert.deepEqual(await exportLatest(root,org),next);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('corrupted backup is rejected',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'crm-backup-test-'));
 try{await createBackup(root,org,{version:1,products:[{id:'1'}]});const dir=path.join(root,'CRM-backup-'+org,'data');const files=await fs.readdir(dir);await fs.writeFile(path.join(dir,files[0]),'broken');await assert.rejects(()=>exportLatest(root,org),/Повреждён/);}
 finally{await fs.rm(root,{recursive:true,force:true});}
});
