const maxKeyGap = 75;
const idleAfterScan = 140;
const maxCodeLength = 512;

type ScanEvent = Pick<KeyboardEvent,'key'|'timeStamp'|'repeat'|'isComposing'|'ctrlKey'|'altKey'|'metaKey'>;

export function keyboardScanner(onCode:(code:string)=>void){
 let buffer='';
 let first=0;
 let last=0;
 let overflow=false;
 let timer:ReturnType<typeof setTimeout>|undefined;

 function reset(){
  clearTimeout(timer);
  timer=undefined;
  buffer='';
  first=last=0;
  overflow=false;
 }

 function finish(){
  const code=overflow?'':buffer.trim();
  reset();
  if(code.length<3||code.length>maxCodeLength)return false;
  onCode(code);
  return true;
 }

 function keyDown(event:ScanEvent,allowIdle:boolean){
  const {key,timeStamp}=event;
  if(event.isComposing||event.repeat||event.ctrlKey||event.altKey||event.metaKey){reset();return false;}
  if(key==='Shift')return false;
  if(key==='Enter'||key==='Tab'){
   if(timeStamp-last>maxKeyGap||last-first>45*(buffer.length-1)){reset();return false;}
   return finish();
  }
  if(key.length!==1){reset();return false;}
  if(timeStamp-last>maxKeyGap)reset();
  if(!buffer)first=timeStamp;
  last=timeStamp;
  clearTimeout(timer);
  if(buffer.length===maxCodeLength){overflow=true;return false;}
  buffer+=key;
  if(allowIdle&&buffer.length>=4&&(last-first)/(buffer.length-1)<=35){
   timer=setTimeout(finish,idleAfterScan);
  }
  return false;
 }

 return {keyDown,reset};
}
