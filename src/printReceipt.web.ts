import {receiptHTML,thermalReceiptHTML,type Receipt} from './receipt';
export async function outputReceipt(receipt:Receipt,mode:'print'|'share',showDiscount=true,format:'a4'|'thermal58'|'thermal80'='a4'){
 const html=format==='a4'?receiptHTML(receipt,{showDiscount}):thermalReceiptHTML(receipt,format==='thermal58'?58:80,{showDiscount});
 if(window.storeDesktop){await window.storeDesktop.document({html,format,name:'receipt-'+receipt.number+'.pdf',mode:mode==='print'?'print':'save'});return;}
 const preview=window.open('','_blank');
 if(!preview)throw Error('Разрешите всплывающие окна, чтобы открыть печать.');
 preview.document.open();preview.document.write(html);preview.document.close();
 preview.addEventListener('afterprint',()=>preview.close(),{once:true});
 preview.setTimeout(()=>{preview.focus();preview.print();},250);
}
