const {spawnSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const path=require('node:path');

const root=path.resolve(__dirname,'..');
const branches=['kara','osh'];
const requested=process.argv.slice(2);
if(process.platform!=='win32'||requested.length>1||requested.some(branch=>!branches.includes(branch))){
 console.error('На Windows: npm run build:windows [-- kara|osh]');
 process.exit(1);
}

function run(module,args,env){
 const result=spawnSync(process.execPath,[require.resolve(module),...args],{cwd:root,env,stdio:'inherit'});
 if(result.error)throw result.error;
 if(result.status!==0)throw Error(module+' завершился с ошибкой '+(result.status??result.signal));
}

for(const branch of requested.length?requested:branches){
 const env={...process.env,EXPO_PUBLIC_BRANCH_MODE:branch,MOBIPART_DESKTOP_BRANCH:branch};
 run('expo/bin/cli',['export','--platform','web','--output-dir','dist-web','--clear'],env);
 const html=readFileSync(path.join(root,'dist-web/index.html'),'utf8');
 const entry=html.match(/src="\/?(_expo\/static\/js\/web\/index-[a-f0-9]+\.js)"/)?.[1];
 if(!entry)throw Error('Не найден основной файл веб-сборки');
 const bundle=readFileSync(path.join(root,'dist-web',entry),'utf8');
 if(!new RegExp("3a97bb69c009'.{0,35}='"+branch+"'").test(bundle))throw Error('Веб-сборка не соответствует филиалу '+branch);
 run('electron-builder/cli.js',[
  '--config','desktop/build.cjs','--win','portable','--x64',
  '--config.directories.output=release/windows-'+branch,
 ],env);
}
