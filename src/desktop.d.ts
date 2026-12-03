export {};
declare global {
 interface Window {storeDesktop?:{
  storageGet:(key:string)=>Promise<string|null>;
  storageSet:(key:string,value:string)=>Promise<void>;
  storageRemove:(key:string)=>Promise<void>;
  document:(options:{html:string;name:string;mode:'print'|'save';format?:'a4'|'thermal58'|'thermal80'|'label';labelSize?:{width:number;height:number}})=>Promise<void>;
  backupChoose:(org:string)=>Promise<string|null>;
  backupStatus:(org:string)=>Promise<{path:string|null;error:string|null;at:string|null}>;
  backupWrite:(org:string,payload:unknown)=>Promise<void>;
  backupExport:(org:string)=>Promise<boolean>;
  notify:(title:string,body:string)=>void;
 };}
}
