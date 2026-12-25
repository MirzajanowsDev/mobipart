import {receiptHTML,thermalReceiptHTML,type Receipt} from './receipt';
import type {LabelSize} from './productLabels';
import {desktopA4Preview} from './a4Preview';

function showPrintPreview(html:string,{pdf,onPrint}:{pdf?:{html:string;number:string};onPrint?:()=>Promise<void>}){
 const dialog=document.createElement('dialog');
 dialog.setAttribute('aria-label','Предпросмотр печати');
 dialog.style.cssText='position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;box-sizing:border-box;margin:0;border:0;padding:0;background:white;color:#20263d';
 const layout=document.createElement('div');
 layout.style.cssText='height:100%;display:flex;flex-direction:column';
 const toolbar=document.createElement('div');
 toolbar.style.cssText='display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;padding:calc(8px + env(safe-area-inset-top)) 8px 8px;border-bottom:1px solid #d9e0e8';
 const back=document.createElement('button');
 back.type='button';
 back.textContent='Закрыть';
 back.autofocus=true;
 back.addEventListener('click',()=>dialog.close());
 const print=document.createElement('button');
 print.type='button';
 print.textContent='Печать';
 print.disabled=true;
 const share=document.createElement('button');
 share.type='button';
 share.textContent='Поделиться';
 share.disabled=true;
 const notice=document.createElement('div');
 notice.setAttribute('role','status');
 notice.style.cssText='padding:0 8px;font-size:14px';
 for(const button of [back,print,share])button.style.cssText='min-height:44px;padding:0 9px;font:inherit';
 const frame=document.createElement('iframe');
 frame.title=pdf?'Документ для печати':'Чек Xprinter';
 frame.style.cssText='display:block;width:100%;flex:1;min-height:0;border:0';
 frame.srcdoc=html;
 frame.addEventListener('load',()=>{print.disabled=false;},{once:true});
 print.addEventListener('click',()=>{
  if(!onPrint){frame.contentWindow?.print();return;}
  print.disabled=true;
  notice.textContent='';
  void onPrint().catch(error=>{
   if(dialog.open)notice.textContent=error instanceof Error?error.message:'Не удалось открыть печать.';
  }).finally(()=>{print.disabled=false;});
 });
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 if(!pdf){
  toolbar.style.cssText+=';align-items:center;padding-inline:16px;font:600 14px system-ui,sans-serif';
  for(const button of [back,print])button.style.cssText+=';padding:0 16px;border:1px solid #cdd5df;border-radius:8px;background:#fff;color:#20263d;cursor:pointer';
  print.style.cssText+=';background:#1d3656;border-color:#1d3656;color:#fff';
  const title=document.createElement('strong');
  title.textContent='Чек Xprinter';
  toolbar.append(back,title,print);
 }else{
  toolbar.append(back,print,share);
 }

 layout.append(toolbar,notice,frame);
 dialog.append(layout);
 document.body.append(dialog);
 dialog.showModal();
 if(!pdf)return;
 void import('./receiptPdf.web').then(({receiptPdfFile})=>receiptPdfFile(pdf.html,pdf.number)).then(file=>{
  if(!dialog.open)return;
  const data={files:[file]};
  const canShare=!!navigator.share&&!!navigator.canShare?.(data);
  if(!canShare)share.textContent='Скачать PDF';
  share.disabled=false;
  share.addEventListener('click',()=>{
   if(canShare){
    void navigator.share(data).catch((error:unknown)=>{
     if(!(error instanceof DOMException&&error.name==='AbortError'))notice.textContent='Не удалось открыть меню отправки. Попробуйте ещё раз.';
    });
    return;
   }
   const url=URL.createObjectURL(file),link=document.createElement('a');
   link.href=url;link.download=file.name;
   toolbar.append(link);link.click();link.remove();
   window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
  });
 }).catch(()=>{
  if(dialog.open)notice.textContent='Не удалось подготовить PDF. Документ можно распечатать.';
 });
}

export async function outputReceipt(receipt:Receipt,mode:'print'|'share',showDiscount=true,format:'a4'|'thermal58'|'thermal80'='a4'){
 const html=format==='a4'?receiptHTML(receipt):thermalReceiptHTML(receipt,format==='thermal58'?58:80,{showDiscount});
 return outputDocument(html,receipt.number,mode,format,format==='a4'?html:receiptHTML(receipt),'receipt-'+receipt.number);
}

export async function outputDocument(html:string,title:string,mode:'print'|'share',format:'a4'|'thermal58'|'thermal80'|'label'='a4',a4HTML=html,fileName=title,labelSize?:LabelSize){
 const desktop=window.storeDesktop;
 const thermal=format==='thermal58'||format==='thermal80';
 if(desktop){
  const run=()=>desktop.document({html,format,labelSize,name:fileName+'.pdf',mode:mode==='print'?'print':'save'});
  if(thermal&&mode==='print'){
   showPrintPreview(thermalPreview(html),{onPrint:run});
   return;
  }
  await run();
  return;
 }
 const appleMobile=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const mobileDevice=appleMobile||/Android/i.test(navigator.userAgent);
 const screenHtml=desktopA4Preview(html,format==='a4'&&!mobileDevice&&window.matchMedia('(min-width: 900px)').matches);
 if((!mobileDevice&&thermal&&mode==='print')||appleMobile||mode==='share'||format==='label'){
  showPrintPreview(thermal&&!mobileDevice?thermalPreview(screenHtml):screenHtml,
   !mobileDevice&&thermal&&mode==='print'?{}:{pdf:{html:a4HTML,number:title}});
  return;
 }
 const preview=window.open('','_blank');
 if(!preview)throw Error('Разрешите всплывающие окна, чтобы открыть печать.');
 preview.document.open();preview.document.write(screenHtml);preview.document.close();
 preview.addEventListener('afterprint',()=>preview.close(),{once:true});
 preview.setTimeout(()=>{preview.focus();preview.print();},250);
}

function thermalPreview(html:string){
 const style='<style>@media screen{html{background:#e8ebee}body{max-width:calc(100% - 24px);margin:18px auto;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.18)}}</style>';
 return html.replace('</head>',style+'</head>');
}