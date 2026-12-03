import React,{useState} from 'react';
import {Modal,ScrollView,Text,View} from 'react-native';
import {SvgXml} from 'react-native-svg';
import {Button,Field,Label,Title,useTheme} from './ui';
import {labelCopies,productLabelSize,productLabelSVG,productLabelsHTML,type LabelProduct} from './productLabels';
import {outputDocument} from './printReceipt';

function labelError(error:unknown){return error instanceof Error?error.message:String(error);}

export function ProductBarcodeField({product,busy,onGenerate}:{product:LabelProduct;busy:boolean;onGenerate:()=>void}){
 const [open,setOpen]=useState(false),[error,setError]=useState('');
 const {styles}=useTheme();
 function generate(){
  setError('');
  try{onGenerate();}catch(error){setError(labelError(error));}
 }
 return <>
  <View style={styles.actions}>
   <Button secondary title="Сгенерировать штрихкод" disabled={busy||!!product.code.trim()} onPress={generate}/>
   <Button secondary title="Печать этикетки" disabled={busy} onPress={()=>setOpen(true)}/>
  </View>
  {!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  {open&&<ProductLabelPreview product={product} onGenerate={onGenerate} onClose={()=>setOpen(false)}/>}
 </>;
}

export function ProductLabelPreview({product,onClose,onGenerate,saveGenerated=false}:{product:LabelProduct;onClose:()=>void;onGenerate:()=>void|Promise<void>;saveGenerated?:boolean}){
 const {C,styles}=useTheme();
 const [copies,setCopies]=useState('1'),[working,setWorking]=useState(false),[error,setError]=useState('');
 let svg='',issue='';
 try{svg=productLabelSVG(product,productLabelSize);labelCopies(copies);}catch(error){issue=labelError(error);}
 async function run(action:()=>void|Promise<void>){
  if(working)return;
  setWorking(true);
  setError('');
  try{await action();}catch(error){setError(labelError(error));}finally{setWorking(false);}
 }
 function print(){
  if(issue)return;
  void run(()=>{
   const html=productLabelsHTML(product,productLabelSize,labelCopies(copies));
   const name='Этикетки '+product.code;
   return outputDocument(html,name,'print','label',html,name,productLabelSize);
  });
 }
 return <Modal visible transparent animationType="fade" onRequestClose={()=>{if(!working)onClose();}}>
  <View style={styles.modalScrim}><View style={{width:'100%',maxWidth:600,maxHeight:'92%',alignSelf:'center',backgroundColor:C.bg,borderRadius:18,overflow:'hidden'}}>
   <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <View style={[styles.actions,{justifyContent:'space-between'}]}>
     <Title>Этикетка 40 × 20 мм</Title>
     <Button secondary title="Закрыть" disabled={working} onPress={onClose}/>
    </View>
    {!product.code.trim()&&<View style={{gap:8}}>
     <Button title={saveGenerated?'Создать и сохранить штрихкод':'Сгенерировать штрихкод'} disabled={working} onPress={()=>void run(onGenerate)}/>
     {!saveGenerated&&<Label>После генерации сохраните товар, чтобы штрихкод находился при сканировании.</Label>}
    </View>}
    <Field label="Количество этикеток" numeric value={copies} onChange={setCopies}/>
    {!!svg&&<View style={{alignItems:'center',padding:12,backgroundColor:'#e9ecef',borderRadius:10}}>
     <SvgXml xml={svg} width="100%" height={175}/>
    </View>}
    {!!issue&&<Text style={styles.muted}>{issue}</Text>}
    {!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <Label>Для XP-365B выберите бумагу 40 × 20 мм, масштаб 100% и печать без полей.</Label>
    <Button title="Печать этикеток" disabled={working||!!issue} onPress={print}/>
   </ScrollView>
  </View></View>
 </Modal>;
}
