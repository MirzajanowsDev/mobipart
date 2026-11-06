const path=require('node:path');
module.exports={
 appId:'com.mobipart.crm.desktop',productName:'Mobipart',
 directories:{app:'desktop',output:'release/windows'},
 files:['main.cjs','preload.cjs','localBackup.cjs','package.json','!**/node_modules/**'],
 extraResources:[{from:'dist-web',to:'web'}],
 win:{target:[{target:'portable',arch:['x64']}],icon:path.join(__dirname,'../assets/market-icon.ico'),signExecutable:false},
 portable:{artifactName:'Mobipart-${version}-Windows-${arch}.exe',requestExecutionLevel:'user'},
};
