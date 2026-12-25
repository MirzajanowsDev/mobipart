import pdfMake from 'pdfmake/build/pdfmake';
import {labelSize} from './productLabels';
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
  const catalog=element.classList.contains('product-catalog');
  const body=Array.from(element.rows,row=>Array.from(row.cells,(cell):TableCell=>{
   const image=catalog?cell.querySelector('img')?.getAttribute('src'):undefined;
   if(image&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image))return {image,fit:[58,58],alignment:'center'};
   return {
   text:catalog?Array.from(cell.childNodes,part=>part instanceof HTMLDivElement?'\n'+text(part):text(part)).join('').trim():text(cell),
   bold:cell.tagName==='TH'||(catalog&&cell.matches('.catalog-name'))||row.classList.contains('total')||row.classList.contains('balance'),
   ...(cell.tagName==='TH'?{fillColor:'#eef0ff'}:{}),
   alignment:cell.classList.contains('center')?'center':cell.matches('.num,.price')?'right':'left',
   };
  }));
  if(!body.length)return [];
  const widths=catalog?Array.from(element.rows[0].cells,cell=>cell.matches('.catalog-photo')?68:cell.matches('.price')?122:'*'):body[0].length===6?[20,'*',43,47,70,80]:body[0].length===4?['*',65,85,85]:body[0].length===3?['*',95,95]:['*',125];
  return [{table:{headerRows:element.tHead?.rows.length??0,widths,body,dontBreakRows:true},layout:'lightHorizontalLines',margin:[0,6,0,8]}];
 }
 if(element.matches('.top,.heading'))return Array.from(element.children).flatMap(documentContent);
 const value=text(element).trim();
 if(!value)return [];
 const heading=element.matches('h1,h2');
 return [{text:value,fontSize:heading?16:9,bold:heading||element.matches('strong,.brand,.badge,.stock-total'),...(element.matches('.stock-total')?{alignment:'right' as const}:{}),margin:[0,0,0,5]}];
}

export async function receiptPdfFile(html:string,number:string):Promise<File>{
 const source=new DOMParser().parseFromString(html,'text/html');
 if(source.body.dataset.receiptFormat==='productLabels'){
  const size=labelSize(source.body.dataset.labelWidth||'',source.body.dataset.labelHeight||'');
  const width=size.width*72/25.4,height=size.height*72/25.4;
  const labels=Array.from(source.body.querySelectorAll('section.label svg'));
  if(!labels.length||labels.length>200)throw Error('Проверьте количество этикеток.');
  const content=labels.map((svg,index)=>({svg:svg.outerHTML,width,height,...(index?{pageBreak:'before' as const}:{})}));
  const blob=await pdfMake.createPdf({pageSize:{width,height},pageMargins:0,info:{title:source.title},content}).getBlob();
  return new File([blob],number.replace(/[\\/:*?"<>|]/g,'-')+'.pdf',{type:'application/pdf'});
 }
 const content=Array.from(source.body.children).flatMap(documentContent);
 const blob=await pdfMake.createPdf({
  pageSize:'A4',pageMargins:[29,35,29,35],defaultStyle:{font:'Roboto',fontSize:9},
  info:{title:source.title},content,
 }).getBlob();
 return new File([blob],number.replace(/[\\/:*?"<>|]/g,'-')+'.pdf',{type:'application/pdf'});
}
