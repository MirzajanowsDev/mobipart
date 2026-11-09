import pdfMake from 'pdfmake/build/pdfmake';
import fonts from 'pdfmake/build/vfs_fonts';
import type {Content,TableCell} from 'pdfmake/interfaces';

pdfMake.addVirtualFileSystem(fonts);

function text(node:Node):string{
 if(node.nodeName==='BR')return '\n';
 if(node.nodeType===Node.TEXT_NODE)return node.textContent??'';
 return Array.from(node.childNodes,text).join('');
}

function documentContent(element:Element):Content[]{
 if(element instanceof HTMLTableElement){
  const body=Array.from(element.rows,row=>Array.from(row.cells,(cell):TableCell=>({
   text:text(cell),
   bold:cell.tagName==='TH'||row.classList.contains('total')||row.classList.contains('balance'),
   ...(cell.tagName==='TH'?{fillColor:'#eef0ff'}:{}),
   alignment:cell.classList.contains('center')?'center':cell.classList.contains('num')?'right':'left',
  })));
  if(!body.length)return [];
  const widths=body[0].length===6?[20,'*',43,47,70,80]:body[0].length===3?['*',95,95]:['*',125];
  return [{table:{headerRows:element.tHead?.rows.length??0,widths,body,dontBreakRows:true},layout:'lightHorizontalLines',margin:[0,6,0,8]}];
 }
 if(element.matches('.top,.heading'))return Array.from(element.children).flatMap(documentContent);
 const value=text(element).trim();
 if(!value)return [];
 const heading=element.matches('h1,h2');
 return [{text:value,fontSize:heading?16:9,bold:heading||element.matches('strong,.brand,.badge'),margin:[0,0,0,5]}];
}

export async function receiptPdfFile(html:string,number:string):Promise<File>{
 const source=new DOMParser().parseFromString(html,'text/html');
 const content=Array.from(source.body.children).flatMap(documentContent);
 const blob=await pdfMake.createPdf({
  pageSize:'A4',pageMargins:[29,35,29,35],defaultStyle:{font:'Roboto',fontSize:9},
  info:{title:source.title},content,
 }).getBlob();
 return new File([blob],number.replace(/[\\/:*?"<>|]/g,'-')+'.pdf',{type:'application/pdf'});
}
