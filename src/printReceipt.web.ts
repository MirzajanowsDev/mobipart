import {receiptHTML,thermalReceiptHTML,type Receipt} from './receipt';
import type {LabelSize} from './productLabels';
import {desktopA4Preview} from './a4Preview';

function showPrintPreview(html:string,a4HTML:string,number:string){
 const dialog=document.createElement('dialog');
 dialog.setAttribute('aria-label','Предпросмотр печати');
 dialog.style.cssText='position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;box-sizing:border-box;margin:0;border:0;padding:0;background:white;color:#20263d';
 const layout=document.createElement('div');
 layout.style.cssText='height:100%;display:flex;flex-direction:column';
 const toolbar=document.createElement('div');
 toolbar.style.cssText='display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;padding:calc(8px + env(safe-area-inset-top)) 8px 8px;border-bottom:1px solid #d9e0e8';
 const back=document.createElement('button');
 back.type='button';
 back.textContent='Назад';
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
 frame.title='Документ для печати';
 frame.style.cssText='display:block;width:100%;flex:1;min-height:0;border:0';
 frame.srcdoc=html;
 frame.addEventListener('load',()=>{print.disabled=false;},{once:true});
 print.addEventListener('click',()=>frame.contentWindow?.print());
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 toolbar.append(back,print,share);
 layout.append(toolbar,notice,frame);
 dialog.append(layout);
 document.body.append(dialog);
 dialog.showModal();
 void import('./receiptPdf.web').then(({receiptPdfFile})=>receiptPdfFile(a4HTML,number)).then(file=>{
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
 const html=format==='a4'?receiptHTML(receipt,{showDiscount}):thermalReceiptHTML(receipt,format==='thermal58'?58:80,{showDiscount});
 return outputDocument(html,receipt.number,mode,format,format==='a4'?html:receiptHTML(receipt,{showDiscount}),'receipt-'+receipt.number);
}

export async function outputDocument(html:string,title:string,mode:'print'|'share',format:'a4'|'thermal58'|'thermal80'|'label'='a4',a4HTML=html,fileName=title,labelSize?:LabelSize){
 if(window.storeDesktop){await window.storeDesktop.document({html,format,labelSize,name:fileName+'.pdf',mode:mode==='print'?'print':'save'});return;}
 const appleMobile=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const mobileDevice=appleMobile||/Android/i.test(navigator.userAgent);
 const screenHtml=desktopA4Preview(html,format==='a4'&&!mobileDevice&&window.matchMedia('(min-width: 900px)').matches);
 if(appleMobile||mode==='share'||format==='label'){
  showPrintPreview(screenHtml,a4HTML,title);
  return;
 }
 const preview=window.open('','_blank');
 if(!preview)throw Error('Разрешите всплывающие окна, чтобы открыть печать.');
 preview.document.open();preview.document.write(screenHtml);preview.document.close();
 preview.addEventListener('afterprint',()=>preview.close(),{once:true});
 preview.setTimeout(()=>{preview.focus();preview.print();},250);
}
