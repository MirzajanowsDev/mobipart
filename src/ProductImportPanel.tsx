import React,{useMemo,useState} from 'react';
import {FlatList,Modal,ScrollView,Switch,View} from 'react-native';
import {importPriceComparison,receiptPriceHistory,prepareSelectedProductImport,productImportMatches,type ImportDraftRow,type ImportRow} from './productImport';
import {pickProductImportFile} from './pickProductImportFile';
import {day,format,type Command,type Movement,type Store} from './domain';
import type {CatalogCategory} from './catalogView';
import {Button,Card,Field,Label,Row,Title,useTheme} from './ui';
import {ProductPhoto} from './ProductPhoto';
import {SupplierInvoicePreview} from './SupplierInvoicePreview';

const importFields:[Exclude<keyof ImportRow,'row'|'photo'|'photoUri'|'photoWarning'>,string,boolean?][]=[
 ['name','Название'],['category','Категория'],['article','Артикул'],['quantity','Количество',true],
 ['cost','Закупочная цена, сом',true],['price','Оптовая цена, сом',true],['dealerPrice','Дилерская цена, сом',true],
];

export function ProductImportPanel({store,categories,expectedCategories,busy,blocked,saveError,onClose,onSave}:{
 store:Store;categories:CatalogCategory[];expectedCategories:CatalogCategory[]|null;busy:boolean;
 blocked:boolean;saveError:string;onClose:()=>void;onSave:(c:Command)=>Promise<boolean>;
}){
 const {C,styles}=useTheme();
 const {products,movements}=store;
 const [reading,setReading]=useState(false),[error,setError]=useState('');
 const [fileName,setFileName]=useState(''),[rows,setRows]=useState<ImportDraftRow[]>([]);
 const [editing,setEditing]=useState<number|null>(null);
 const [previous,setPrevious]=useState<Movement>();
 const preview=useMemo(()=>prepareSelectedProductImport(rows,categories),[rows,categories]);
 const issues=useMemo(()=>new Map(preview.issues.map(issue=>[issue.row,issue.message])),[preview.issues]);
 const findMatch=useMemo(()=>productImportMatches(products),[products]);
 const {prices:receiptCosts}=useMemo(()=>receiptPriceHistory(movements),[movements]);
 const excluded=rows.length-preview.accepted.length-preview.issues.length;
 const disabled=busy||reading;

 function changeRow(id:number,patch:Partial<ImportDraftRow>){
  setRows(current=>current.map(row=>row.row===id?{...row,...patch}:row));
 }
 async function choose(){
  setReading(true);setError('');
  try{
   const imported=await pickProductImportFile();
   if(!imported)return;
   if(imported.rows.length>2000)throw Error('В одном файле может быть до 2 000 товаров.');
   setRows(imported.rows.map(row=>({...row,included:true})));
   setFileName(imported.name);setEditing(null);
  }catch(e){setError(e instanceof Error?e.message:'Не удалось прочитать файл.');}
  finally{setReading(false);}
 }

 const intro=<View style={{gap:8}}>
  {!fileName&&<><Label>Загрузите Excel или CSV. Колонки: категория, название, артикул, количество, закупочная, оптовая и дилерская цены. Пустые цены и количество считаются нулём.</Label>
   <Label>Вставьте фото в строку товара в файле XLSX. Если есть колонка «Фото», разместите изображение в ней.</Label>
   <Label>После загрузки можно изменить позиции и выбрать, какие товары добавить.</Label></>}
  <Button secondary={!!fileName} title={reading?'Читаем файл…':fileName?'Выбрать другой файл':'Выбрать файл'} disabled={disabled||blocked} onPress={()=>void choose()}/>
  {fileName&&<><Title>{fileName}</Title><Label>Исправьте нужные позиции или снимите отметку «Включить».</Label></>}
 </View>;

 return <Modal visible transparent animationType="fade" onRequestClose={()=>{if(previous)setPrevious(undefined);else if(!disabled)onClose();}}>
  <View style={styles.modalScrim}><View style={{width:'100%',maxWidth:840,height:fileName?'94%':undefined,maxHeight:'94%',alignSelf:'center',backgroundColor:C.bg,borderRadius:16,overflow:'hidden'}}>
   {previous&&<SupplierInvoicePreview store={store} movement={previous} backLabel="Назад к импорту" onBack={()=>setPrevious(undefined)}/>}
   <View style={previous?{display:'none'}:fileName?{flex:1,minHeight:0}:undefined}>
   <View style={[styles.actions,{justifyContent:'space-between',padding:12}]}><Title>{fileName?'Предпросмотр импорта':'Импорт номенклатуры'}</Title><Button secondary title="Закрыть" disabled={disabled} onPress={onClose}/></View>
   {fileName?<FlatList style={{flex:1,minHeight:0}} data={rows} keyExtractor={row=>String(row.row)} keyboardShouldPersistTaps="handled"
    contentContainerStyle={styles.content} ListHeaderComponent={intro} ListEmptyComponent={<Label>Все позиции удалены.</Label>}
    renderItem={({item:row})=>{
     const match=findMatch(row);
     const comparison=match?importPriceComparison(row,match.product):undefined;
     const receipt=match?receiptCosts.get(match.product.id):undefined;
     const expanded=editing===row.row;
     return <Card>
      <Row title={row.name.trim()||'Без названия'} sub={'Строка '+row.row+' · '+(row.category.trim()||'Прочее')+' · '+(row.article.trim()||'Без артикула')+' · '+(row.quantity.trim()||'0')+' шт.'}/>
      {row.photoUri&&<ProductPhoto uri={row.photoUri} name={row.name} size={64} fit="contain"/>}
      {row.photoWarning&&<Label>Фото не удалось прочитать. Товар будет добавлен без фото.</Label>}
      {match&&<Label>{match.by==='article'?'Совпадает артикул':'Совпадает название'} в каталоге: {match.product.name}{match.product.archived?' (в корзине)':''}</Label>}
      {comparison?<><Label>Цена из карточки → цена из файла</Label>{comparison.map(({key,label,before,after})=>
       <Row key={key} title={label} value={format(before)+' → '+(after===undefined?'ошибка':format(after))}/>)}</>:
       <Label>Закупочная: {row.cost||'0'} · оптовая: {row.price||'0'} · дилерская: {row.dealerPrice||'0'} сом</Label>}
      {receipt&&<Row title="Закупочная в последней приёмке"
       sub={(receipt.invoice.documentNumber?receipt.invoice.documentNumber+' · ':'')+day(new Date(receipt.invoice.at))}
       value={format(receipt.cost)} onPress={()=>setPrevious(receipt.invoice)}/>}
      {row.included&&issues.has(row.row)&&<Label>Пропуск: {issues.get(row.row)}</Label>}
      <View style={[styles.actions,{alignItems:'center'}]}>
       <View style={{flexDirection:'row',alignItems:'center',gap:6}}><Label>Включить</Label>
        <Switch accessibilityLabel={'Включить строку '+row.row} value={row.included} disabled={disabled} onValueChange={included=>changeRow(row.row,{included})}/></View>
       <Button secondary title={expanded?'Готово':'Редактировать'} disabled={disabled} onPress={()=>setEditing(expanded?null:row.row)}/>
       <Button secondary title="Удалить" disabled={disabled} onPress={()=>{setRows(current=>current.filter(item=>item.row!==row.row));if(expanded)setEditing(null);}}/>
      </View>
      {expanded&&<View style={styles.formColumns}>{importFields.map(([key,label,numeric])=>
       <View key={key} style={styles.formColumn}><Field label={label} numeric={numeric} value={String(row[key])} onChange={value=>{if(!disabled)changeRow(row.row,{[key]:value});}}/></View>
      )}</View>}
     </Card>;
    }}/>:<ScrollView contentContainerStyle={styles.content}>{intro}</ScrollView>}
   <View style={{padding:12,gap:8,borderTopWidth:1,borderTopColor:C.line}}>
    {fileName&&<><Label>Готовы: {preview.accepted.length} · Исключены: {excluded} · Будут пропущены: {preview.issues.length}</Label>
     <Button title={busy?'Импортируем…':'Добавить товары ('+preview.accepted.length+')'} disabled={disabled||blocked||!preview.accepted.length}
      onPress={()=>void onSave({type:'productImport',products:preview.accepted,categories:preview.categories,expectedCategories}).then(ok=>{if(ok)onClose();})}/></>}
    {blocked&&<Label>Подключитесь к интернету и проверьте неподтверждённые операции.</Label>}
    {!!(error||saveError)&&<Label>{error||saveError}</Label>}
   </View>
   </View>
  </View></View>
 </Modal>;
}
