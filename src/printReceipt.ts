import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {File,Paths} from 'expo-file-system';
import {labelSize,type LabelSize} from './productLabels';
import {receiptHTML,thermalReceiptHTML,type Receipt} from './receipt';

let activeRequest:{mode:'print'|'share';promise:Promise<void>}|undefined;
export async function outputReceipt(receipt:Receipt,mode:'print'|'share',showDiscount=true,format:'a4'|'thermal58'|'thermal80'='a4'){
 const html=format==='a4'?receiptHTML(receipt,{showDiscount}):thermalReceiptHTML(receipt,format==='thermal58'?58:80,{showDiscount});
 return outputDocument(html,'Товарный чек '+receipt.number,mode,format);
}

export async function outputDocument(html:string,title:string,mode:'print'|'share',format:'a4'|'thermal58'|'thermal80'|'label'='a4',_shareHTML=html,_fileName=title,dimensions?:LabelSize){
 const label=format==='label'?labelSize(String(dimensions?.width??''),String(dimensions?.height??'')):undefined;
 if(activeRequest){if(activeRequest.mode===mode){await activeRequest.promise;return;}await activeRequest.promise.catch(()=>{});}
 const promise=(async()=>{
  // Expo sizes use 72 pixels per inch: A4 = 595.28 × 841.89.
  if(mode==='print'){if(label){await Print.printAsync({html,width:label.width*72/25.4,height:label.height*72/25.4});return;}if(format==='a4')await Print.printAsync({html,width:595.28,height:841.89});else await Print.printAsync({html,width:(format==='thermal58'?58:80)*72/25.4});return;}
  if(!await Sharing.isAvailableAsync())throw Error('Меню отправки PDF недоступно. Используйте печать и сохранение в PDF.');
  const {uri}=await Print.printToFileAsync({html,width:label?label.width*72/25.4:595.28,height:label?label.height*72/25.4:841.89});
  const file=new File(Paths.cache,title.replace(/[\\/:*?"<>|]/g,'-')+'-'+Date.now()+'.pdf');
  new File(uri).move(file);
  await Sharing.shareAsync(file.uri,{mimeType:'application/pdf',UTI:'.pdf',dialogTitle:title});
 })();
 activeRequest={mode,promise};
 try{await promise;}finally{if(activeRequest?.promise===promise)activeRequest=undefined;}
}
