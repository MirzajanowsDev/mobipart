import React,{useEffect,useState} from 'react';
import {Modal,Platform,ScrollView,View} from 'react-native';
import {Text} from './InterfaceTypography';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {SvgXml} from 'react-native-svg';
import {Button,Field,Label,Title,useTheme} from './ui';
import {labelCopies,labelSize,productLabelSVG,productLabelsHTML,type LabelProduct} from './productLabels';
import {outputDocument} from './printReceipt';

const sizeKey='mobipart.labelPrinter.size.v2';
export function ProductBarcodeField({product,busy,onGenerate,allowPrint=true}:{product:LabelProduct;busy:boolean;onGenerate:()=>void;allowPrint?:boolean}){
 const [open,setOpen]=useState(false);
 const [error,setError]=useState('');
 const {styles}=useTheme();
 return <><View style={styles.actions}><Button secondary title="Сгенерировать штрихкод" disabled={busy||!!product.code.trim()} onPress={()=>{setError('');try{onGenerate();}catch(e){setError(e instanceof Error?e.message:String(e));}}}/>{allowPrint&&<Button secondary title="Печать этикетки" disabled={busy} onPress={()=>setOpen(true)}/>}</View><Label>Новый код сохранится вместе с товаром.{allowPrint?' Этикетку можно распечатать отдельно.':''}</Label>{!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}{open&&<ProductLabelPreview product={product} onGenerate={onGenerate} onClose={()=>setOpen(false)}/>}</>;
}
export function ProductLabelPreview({product,onClose,onGenerate,saveGenerated=false}:{product:LabelProduct;onClose:()=>void;onGenerate?:()=>void|Promise<void>;saveGenerated?:boolean}){
 const {C,styles}=useTheme();
 const [width,setWidth]=useState('40'),[height,setHeight]=useState('20'),[copies,setCopies]=useState('1'),[printing,setPrinting]=useState(false),[error,setError]=useState('');
 const [generating,setGenerating]=useState(false),working=printing||generating;
 useEffect(()=>{let live=true;void AsyncStorage.getItem(sizeKey).then(raw=>{if(!live||!raw)return;try{const saved=JSON.parse(raw);labelSize(String(saved.width),String(saved.height));setWidth(String(saved.width));setHeight(String(saved.height));}catch{}}).catch(()=>{});return()=>{live=false;};},[]);
 let svg='',issue='';
 try{const size=labelSize(width,height);labelCopies(copies);svg=productLabelSVG(product,size);}catch(e){issue=e instanceof Error?e.message:String(e);}
 async function generate(){
  if(working||!onGenerate)return;setGenerating(true);setError('');
  try{await onGenerate();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setGenerating(false);}
 }
 async function print(){
  if(working||issue)return;setPrinting(true);setError('');
  try{const size=labelSize(width,height);const html=productLabelsHTML(product,size,labelCopies(copies));void AsyncStorage.setItem(sizeKey,JSON.stringify(size)).catch(()=>{});await outputDocument(html,'Этикетки '+product.code,'print','label',html,'labels-'+product.code,size);}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setPrinting(false);}
 }
 return <Modal visible transparent animationType="fade" onRequestClose={()=>{if(!working)onClose();}}><View style={styles.modalScrim}><View style={{width:'100%',maxWidth:600,maxHeight:'92%',alignSelf:'center',backgroundColor:C.bg,borderRadius:18,overflow:'hidden'}}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
  <View style={[styles.actions,{justifyContent:'space-between'}]}><Title>Этикетка XP-365B</Title><Button secondary title="Закрыть этикетку" disabled={working} onPress={onClose}/></View>
  <Label>На этикетке: оптовая цена и штрихкод. Цена в выбранной валюте: {product.priceText||'не указана'}.</Label>
  {!product.code.trim()&&<View style={{gap:8}}><Label>У товара пока нет штрихкода. Создайте его, чтобы напечатать этикетку.</Label>{onGenerate&&<Button title={generating?'Сохранение…':saveGenerated?'Создать и сохранить штрихкод':'Сгенерировать штрихкод'} disabled={working} onPress={()=>void generate()}/>}<Label>{saveGenerated?'Новый код будет сохранён в карточке товара до печати.':'После создания кода сохраните товар в основной форме.'}</Label></View>}
  <Label>Выберите размер одной наклейки в вашем рулоне — ширина × высота, мм.</Label>
  <View style={styles.actions}>{[[40,20],[40,30],[50,30],[58,40]].map(([w,h])=><Button key={w+'x'+h} title={w+' × '+h+' мм'} disabled={printing} secondary={width!==String(w)||height!==String(h)} onPress={()=>{setWidth(String(w));setHeight(String(h));}}/>)}</View>
  <View style={[styles.actions,{alignItems:'flex-start'}]}><View style={{flex:1,minWidth:100}}><Field label="Ширина этикетки, мм" numeric value={width} onChange={setWidth}/></View><View style={{flex:1,minWidth:100}}><Field label="Высота этикетки, мм" numeric value={height} onChange={setHeight}/></View></View>
  <Field label="Количество этикеток" numeric value={copies} onChange={setCopies}/>
  {!!svg&&<View style={{alignItems:'center',padding:12,backgroundColor:'#e9ecef',borderRadius:10}}><SvgXml xml={svg} width="100%" height={Math.min(270,Math.max(110,Number(height)/Number(width)*350))}/><Label>Предпросмотр · {width} × {height} мм</Label></View>}
  {!!issue&&<Text style={styles.muted}>{issue}</Text>}{!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  <Label>В окне печати выберите XP-365B, такой же размер этикетки, масштаб 100% и поля 0. В драйвере должен быть выбран режим этикеток.</Label>
  <Button title={printing?'Подготовка…':'Печать этикеток'} disabled={working||!!issue} onPress={()=>void print()}/>
  {Platform.OS==='web'&&/iPhone|iPad|iPod/i.test(navigator.userAgent)&&<Label>Для USB-принтера печатайте с компьютера. На iPhone можно сохранить PDF и передать его для печати.</Label>}
 </ScrollView></View></View></Modal>;
}
