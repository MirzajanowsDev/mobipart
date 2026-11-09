const path=require('node:path');
const branch=process.env.MOBIPART_DESKTOP_BRANCH;
const suffix=branch==='osh'?'Osh':branch==='kara'?'Kara-Suu':'';
module.exports={
 appId:'com.mobipart.crm.desktop'+(branch==='osh'?'.osh':branch==='kara'?'.kara':''),productName:'Mobipart'+(suffix?' '+suffix:''),
 extraMetadata:{branchMode:branch==='osh'||branch==='kara'?branch:'combined'},
 directories:{app:'desktop',output:'release/windows'},
 files:['main.cjs','preload.cjs','localBackup.cjs','package.json','!**/node_modules/**'],
 extraResources:[{from:'dist-web',to:'web'}],
 win:{target:[{target:'portable',arch:['x64']}],icon:path.join(__dirname,'../assets/mobipart-app-icon.png'),signExecutable:false},
 portable:{artifactName:suffix?'Mobipart-'+suffix+'-${version}-Windows-${arch}.exe':'Mobipart-${version}-Windows-${arch}.exe',requestExecutionLevel:'user'},
};
