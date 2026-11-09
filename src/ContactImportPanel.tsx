import React,{useState} from 'react';
import {Modal,ScrollView,View} from 'react-native';
import {getDocumentAsync} from 'expo-document-picker';
import {File} from 'expo-file-system';
import {parseContactFile,prepareContactImport} from './contactImport';
import type {Command,Contact} from './domain';
import {Button,Card,Label,Row,Title,useTheme} from './ui';

export function ContactImportPanel({contacts,busy,blocked,saveError,onClose,onSave}:{contacts:Contact[];busy:boolean;blocked:boolean;saveError:string;onClose:()=>void;onSave:(command:Command)=>Promise<boolean>}){
 const {C,styles}=useTheme();
 const [reading,setReading]=useState(false),[error,setError]=useState('');
 const [file,setFile]=useState<{name:string;rows:Awaited<ReturnType<typeof parseContactFile>>}>();
 const preview=file?prepareContactImport(file.rows,contacts):undefined;

 async function choose(){
  setReading(true);setError('');
  try{
   const picked=await getDocumentAsync({type:'*/*',copyToCacheDirectory:true,base64:false});
   if(picked.canceled)return;
   const asset=picked.assets[0];
   setFile(undefined);
   const source=asset.file||new File(asset.uri);
   let bytes:ArrayBuffer;
   try{
    if((asset.size??source.size)>4*1024*1024)throw Error('Файл больше 4 МБ. Разделите список на части.');
    bytes=await source.arrayBuffer();
   }finally{
    if(asset.file&&asset.uri.startsWith('blob:'))URL.revokeObjectURL(asset.uri);
   }
   const rows=await parseContactFile(asset.name,bytes);
   prepareContactImport(rows,contacts);
   setFile({name:asset.name,rows});
  }catch(e){setError(e instanceof Error?e.message:'Не удалось прочитать файл.');}
  finally{setReading(false);}
 }

 return <Modal visible transparent animationType="fade" onRequestClose={()=>{if(!busy&&!reading)onClose();}}>
  <View style={styles.modalScrim}><View style={{width:'100%',maxWidth:720,maxHeight:'94%',alignSelf:'center',backgroundColor:C.bg,borderRadius:16}}>
   <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={[styles.actions,{justifyContent:'space-between'}]}><Title>Импорт контактов</Title><Button secondary title="Закрыть" disabled={busy||reading} onPress={onClose}/></View>
    <Label>Excel или CSV: на первом листе используйте столбцы «Имя», «Телефон» и, при необходимости, «Заметка». Из телефона можно загрузить экспорт группы или списка в формате VCF.</Label>
    <Label>Для SQL поддерживается список INSERT INTO с указанными столбцами и обычными значениями.</Label>
    <Button title={reading?'Читаем файл…':'Выбрать файл'} disabled={busy||reading||blocked} onPress={()=>void choose()}/>
    {file&&preview&&<Card>
     <Title>{file.name}</Title>
     <Label>К добавлению: {preview.accepted.length} · Дубликаты: {preview.duplicates} · Строки с ошибками: {preview.invalid}</Label>
     {preview.accepted.slice(0,8).map(contact=><Row key={contact.phone} title={contact.name} sub={contact.phone}/>)}
     {preview.accepted.length>8&&<Label>И ещё {preview.accepted.length-8} контактов</Label>}
     <Button title={busy?'Импортируем…':'Добавить контакты'} disabled={busy||reading||blocked||!preview.accepted.length}
      onPress={()=>void onSave({type:'contactImport',contacts:preview.accepted}).then(ok=>{if(ok)onClose();})}/>
    </Card>}
    {blocked&&<Label>Подключитесь к интернету и проверьте неподтверждённые операции.</Label>}
    {!!(error||saveError)&&<Label>{error||saveError}</Label>}
   </ScrollView>
  </View></View>
 </Modal>;
}
