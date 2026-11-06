import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {File,Paths} from 'expo-file-system';
import {receiptHTML,thermalReceiptHTML,type Receipt} from './receipt';

let activeRequest:{mode:'print'|'share';promise:Promise<void>}|undefined;
export async function outputReceipt(receipt:Receipt,mode:'print'|'share',showDiscount=true,format:'a4'|'thermal58'|'thermal80'='a4'){
 if(activeRequest){if(activeRequest.mode===mode){await activeRequest.promise;return;}await activeRequest.promise.catch(()=>{});}
 const promise=(async()=>{
  const html=format==='a4'?receiptHTML(receipt,{showDiscount}):thermalReceiptHTML(receipt,format==='thermal58'?58:80,{showDiscount});
  // Expo sizes use 72 pixels per inch: A4 = 595.28 × 841.89.
  if(mode==='print'){if(format==='a4')await Print.printAsync({html,width:595.28,height:841.89});else await Print.printAsync({html,width:(format==='thermal58'?58:80)*72/25.4});return;}
  if(!await Sharing.isAvailableAsync())throw Error('Меню отправки PDF недоступно. Используйте печать и сохранение в PDF.');
  const {uri}=await Print.printToFileAsync({html,width:595.28,height:841.89});
  const file=new File(Paths.cache,'receipt-'+receipt.number.replace(/[^\w-]/g,'')+'-'+Date.now()+'.pdf');
  new File(uri).move(file);
  await Sharing.shareAsync(file.uri,{mimeType:'application/pdf',UTI:'.pdf',dialogTitle:'Товарный чек '+receipt.number});
 })();
 activeRequest={mode,promise};
 try{await promise;}finally{if(activeRequest?.promise===promise)activeRequest=undefined;}
}
