const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const validHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
async function writeNew(file,body){const temp=file+'.'+crypto.randomUUID()+'.tmp';await fs.writeFile(temp,body,{encoding:'utf8',flag:'wx'});try{await fs.link(temp,file);}finally{await fs.unlink(temp);}}
async function createBackup(root,orgId,payload){
 if(!/^[a-f0-9-]{36}$/i.test(orgId)||!payload||payload.version!==1||typeof payload!=='object'||Array.isArray(payload))throw Error('Некорректные данные для копии');
 const dir=path.join(root,'CRM-backup-'+orgId), chunks=path.join(dir,'data');
 await fs.mkdir(chunks,{recursive:true});
 const parts={};
 async function put(value){const body=JSON.stringify(value);if(body===undefined)throw Error('Некорректные данные');const key=hash(body),file=path.join(chunks,key+'.json');try{await fs.access(file);const existing=await fs.readFile(file,'utf8');if(hash(existing)!==key)throw Error('Повреждён файл резервной копии');}catch(e){if(e.code!=='ENOENT')throw e;try{await writeNew(file,body);}catch(err){if(err.code!=='EEXIST')throw err;const existing=await fs.readFile(file,'utf8');if(hash(existing)!==key)throw Error('Повреждён файл резервной копии');}}return key;}
 for(const [key,value] of Object.entries(payload)){if(Array.isArray(value)){const items=[];for(const item of value)items.push(await put(item));parts[key]={array:items};}else parts[key]={value:await put(value)};}
 const identity=hash(JSON.stringify(parts));
 const files=(await fs.readdir(dir)).filter(n=>/^snapshot-.*\.json$/.test(n)).sort().reverse();
 let lastAt=0;if(files.length){const last=JSON.parse(await fs.readFile(path.join(dir,files[0]),'utf8'));if(last.orgId!==orgId||last.format!=='crm-local-backup-v1'||hash(JSON.stringify(last.parts))!==last.identity)throw Error('Повреждён список данных копии');if(last.identity===identity)return {created:false,at:last.at};lastAt=Date.parse(last.at)||0;}
 const at=new Date(Math.max(Date.now(),lastAt+1)).toISOString();const manifest={format:'crm-local-backup-v1',orgId,at,identity,parts};
 const file='snapshot-'+at.replace(/[:.]/g,'-')+'-'+crypto.randomUUID()+'.json';
 await writeNew(path.join(dir,file),JSON.stringify(manifest,null,2));
 return {created:true,at};
}
async function exportLatest(root,orgId){
 const dir=path.join(root,'CRM-backup-'+orgId),files=(await fs.readdir(dir)).filter(n=>/^snapshot-.*\.json$/.test(n)).sort().reverse();
 if(!files.length)throw Error('Локальных копий пока нет');
 const m=JSON.parse(await fs.readFile(path.join(dir,files[0]),'utf8'));
 if(m.format!=='crm-local-backup-v1'||m.orgId!==orgId||!m.parts||hash(JSON.stringify(m.parts))!==m.identity)throw Error('Повреждён список данных копии');
 async function get(key){if(!validHash(key))throw Error('Некорректный файл копии');const body=await fs.readFile(path.join(dir,'data',key+'.json'),'utf8');if(hash(body)!==key)throw Error('Повреждён файл резервной копии');return JSON.parse(body);}
 const result={};for(const [key,entry] of Object.entries(m.parts)){let value;if(Array.isArray(entry.array)){value=[];for(const item of entry.array)value.push(await get(item));}else value=await get(entry.value);Object.defineProperty(result,key,{value,enumerable:true,writable:true,configurable:true});}
 return result;
}
module.exports={createBackup,exportLatest};
