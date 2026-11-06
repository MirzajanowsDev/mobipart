const fs=require('node:fs');
const path=require('node:path');
const {Readable}=require('node:stream');
const {pipeline}=require('node:stream/promises');
(async()=>{
 const build=JSON.parse(fs.readFileSync(path.resolve('release/apk-build.json'),'utf8').replace(/^\uFEFF/,''));
 if(build.status!=='FINISHED'||!build.artifacts?.buildUrl)throw Error('APK build is not finished');
 const file=path.resolve('release/Mobipart-1.1.5-preview.apk');
 const response=await fetch(build.artifacts.buildUrl);if(!response.ok)throw Error('Download failed: '+response.status);
 await pipeline(Readable.fromWeb(response.body),fs.createWriteStream(file));
 const header=Buffer.alloc(4),handle=fs.openSync(file,'r');fs.readSync(handle,header,0,4,0);fs.closeSync(handle);
 if(header.subarray(0,2).toString()!=='PK')throw Error('Invalid APK archive');
 console.log(JSON.stringify({file,bytes:fs.statSync(file).size,buildId:build.id}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
