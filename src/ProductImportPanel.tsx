import React,{useState} from 'react';
import {Modal,ScrollView,View} from 'react-native';
import {getDocumentAsync} from 'expo-document-picker';
import {File} from 'expo-file-system';
import {parseProductFile,prepareProductImport} from './productImport';
import type {Command} from './domain';
import type {CatalogCategory} from './catalogView';
import {Button,Card,Label,Row,Title,useTheme} from './ui';
export function ProductImportPanel({categories,expectedCategories,busy,blocked,saveError,onClose,onSave}:{categories:CatalogCategory[];expectedCategories:CatalogCategory[]|null;busy:boolean;blocked:boolean;saveError:string;onClose:()=>void;onSave:(c:Command)=>Promise<boolean>}){
 const {C,styles}=useTheme();const [reading,setReading]=useState(false),[error,setError]=useState('');
 const [file,setFile]=useState<{name:string;rows:Awaited<ReturnType<typeof parseProductFile>>}>();
 const preview=file?prepareProductImport(file.rows,categories):undefined;
 async function choose(){setReading(true);setError('');try{
  const picked=await getDocumentAsync({type:'*/*',copyToCacheDirectory:true,base64:false});if(picked.canceled)return;
  const asset=picked.assets[0];setFile(undefined);const source=asset.file||new File(asset.uri);let bytes:ArrayBuffer;
  try{if((asset.size??source.size)>4*1024*1024)throw Error('Файл больше 4 МБ. Разделите список на части.');bytes=await source.arrayBuffer();}finally{if(asset.file&&asset.uri.startsWith('blob:'))URL.revokeObjectURL(asset.uri);}
  const rows=await parseProductFile(asset.name,bytes);prepareProductImport(rows,categories);setFile({name:asset.name,rows});
 }catch(e){setError(e instanceof Error?e.message:'Не удалось прочитать файл.');}finally{setReading(false);}}
 return <Modal visible transparent animationType="fade" onRequestClose={()=>{if(!busy&&!reading)onClose();}}><View style={styles.modalScrim}><View style={{width:'100%',maxWidth:720,maxHeight:'94%',alignSelf:'center',backgroundColor:C.bg,borderRadius:16}}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
 <View style={[styles.actions,{justifyContent:'space-between'}]}><Title>Импорт номенклатуры</Title><Button secondary title="Закрыть" disabled={busy||reading} onPress={onClose}/></View>
 <Label>Excel или CSV. Заголовки: Категория, Название, Артикул, Количество, Закупочная цена, Оптовая цена, Дилерская цена. Цены указываются в сомах, например 125,50 или 125.50.</Label><Label>Количество и цены можно оставить пустыми: они будут равны 0. Артикул необязателен. Каждая корректная строка добавляется как отдельный товар. Одинаковые артикулы разрешены.</Label>
 <Button title={reading?'Читаем файл…':'Выбрать файл'} disabled={busy||reading||blocked} onPress={()=>void choose()}/>
 {file&&preview&&<Card><Title>{file.name}</Title><Label>К добавлению: {preview.accepted.length} · Пропущено: {preview.issues.length}</Label>
 {preview.accepted.slice(0,8).map((p,i)=><Row key={i} title={p.name} sub={`${p.category} · ${p.article||'Без артикула'} · ${p.stock} шт. · закупка ${(p.cost??0)/100} · опт ${(p.price??0)/100} · дилер ${(p.dealerPrice??0)/100}`}/>)}
 {preview.accepted.length>8&&<Label>И ещё {preview.accepted.length-8} товаров</Label>}
 {!!preview.issues.length&&<Title>Причины пропуска строк</Title>}
 {preview.issues.map(issue=><Label key={issue.row}><Label>Строка {issue.row}. </Label>{issue.message}</Label>)}
 <Button title={busy?'Импортируем…':'Добавить товары'} disabled={busy||reading||blocked||!preview.accepted.length} onPress={()=>void onSave({type:'productImport',products:preview.accepted,categories:preview.categories,expectedCategories}).then(ok=>{if(ok)onClose();})}/></Card>}
 {blocked&&<Label>Подключитесь к интернету и проверьте неподтверждённые операции.</Label>}{error&&<Label>Ошибка чтения файла. {error}</Label>}{!error&&saveError&&<Label>Ошибка сохранения. {saveError}</Label>}
 </ScrollView></View></View></Modal>;
}
