import type {Product} from './domain';
import {catalogPhoto,catalogPrice,catalogPriceLabels,type CatalogLayout,type CatalogPhoto} from './catalog.ts';

export const catalogExcelMime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function catalogExcel(products:Product[],{includePhotos,price}:CatalogLayout,photos:ReadonlyMap<string,CatalogPhoto>){
 const {default:ExcelJS}=await import('exceljs');
 const workbook=new ExcelJS.Workbook();
 const sheet=workbook.addWorksheet('Каталог',{views:[{state:'frozen',ySplit:1}]});
 sheet.columns=[
  ...(includePhotos?[{header:'Фото',key:'photo',width:15}]:[]),
  {header:'Название',key:'name',width:54},
  ...(price!=='none'?[{header:catalogPriceLabels[price]+', сом',key:'price',width:24,style:{numFmt:'#,##0.00'}}]:[]),
 ];
 sheet.getRow(1).font={bold:true};
 for(const product of products){
  const row=sheet.addRow({name:product.name,...(price!=='none'?{price:catalogPrice(product,price)/100}:{})});
  row.alignment={vertical:'middle'};
  const name=row.getCell('name');
  name.font={bold:true};
  name.alignment={vertical:'middle',wrapText:true};
  const photo=includePhotos?catalogPhoto(photos,product.id):undefined;
  const dimensions=photos.get(product.id);
  if(photo&&dimensions){
   row.height=66;
   const scale=80/Math.max(dimensions.width,dimensions.height);
   const image=workbook.addImage({base64:photo,extension:'jpeg'});
   sheet.addImage(image,{tl:{col:.08,row:row.number-1+.05},ext:{width:dimensions.width*scale,height:dimensions.height*scale},editAs:'oneCell'});
  }
 }
 return new Uint8Array(await workbook.xlsx.writeBuffer());
}
