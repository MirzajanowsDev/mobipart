import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Image,Modal,Pressable,ScrollView,View} from 'react-native';
import {Text} from './InterfaceTypography';
import type {Product} from './domain';
import {ProductPhoto} from './ProductPhoto';
import {matchProductPhotos,type PhotoMatch} from './photoMatch';
import type {PhotoIndex} from './photoIndex';
import {describePhoto,releaseSearchPhoto} from './photoSearchPixels';
import {pickPhoto} from './photos';
import {Button,Icon,Label,Title,useTheme} from './ui';

export function PhotoSearch({products,index,accountId,onClose,onSelect}:{
 products:Product[];
 index:PhotoIndex;
 accountId:string;
 onClose:()=>void;
 onSelect:(product:Product)=>void;
}){
 const {C,styles}=useTheme();
 const task=useRef<AbortController|null>(null),previousPhoto=useRef('');
 const [busy,setBusy]=useState(false),[photo,setPhoto]=useState(''),[progress,setProgress]=useState('');
 const [results,setResults]=useState<PhotoMatch[]|null>(null),[error,setError]=useState(''),[unavailable,setUnavailable]=useState(0);
 const hasPhotos=products.some(product=>!!product.photoUri);

 useEffect(()=>{
  const warming=new AbortController();
  void index.prewarm(products,warming.signal);
  return ()=>warming.abort();
 },[index,products]);
 useEffect(()=>()=>{task.current?.abort();if(previousPhoto.current)releaseSearchPhoto(previousPhoto.current);},[]);

 async function search(camera:boolean){
  if(task.current||!hasPhotos)return;
  const controller=new AbortController();
  const {signal}=controller;
  task.current=controller;
  setBusy(true);setError('');setProgress('');
  try{
   const captured=await pickPhoto(camera);
   if(!captured)return;
   if(signal.aborted){releaseSearchPhoto(captured);return;}
   if(previousPhoto.current)releaseSearchPhoto(previousPhoto.current);
   previousPhoto.current=captured;
   setPhoto(captured);setResults(null);setUnavailable(0);setProgress('Сравниваем фотографии…');
   const [query]=await Promise.all([describePhoto(captured),index.load()]);
   if(signal.aborted)return;
   const result=await matchProductPhotos(products,query,index.get,signal,(done,total,matches)=>{
    setProgress(`Проверено фото: ${done} из ${total}`);
    if(matches.length)setResults(matches);
   },index.entries);
   if(!signal.aborted){setResults(result.matches);setUnavailable(result.unavailable);}
  }catch(error){
   if(!signal.aborted)setError(error instanceof Error?error.message:'Не удалось обработать фото.');
  }finally{
   if(task.current===controller)task.current=null;
   if(!signal.aborted){setBusy(false);setProgress('');}
  }
 }

 return <Modal visible transparent animationType="fade" onRequestClose={onClose}>
  <View style={styles.modalScrim}><View accessibilityViewIsModal style={{width:'100%',maxWidth:580,maxHeight:'90%',alignSelf:'center',backgroundColor:C.white,borderRadius:18,padding:16,gap:12}}>
   <View style={styles.calendarHeader}>
    <Title>Поиск по фото</Title>
    <Pressable accessibilityRole="button" accessibilityLabel="Закрыть поиск по фото" onPress={onClose} style={styles.calendarNav}><Icon name="close"/></Pressable>
   </View>
   {hasPhotos?<View style={[styles.actions,{flexWrap:'wrap'}]}>
    <Button icon="camera" title={photo?'Снять заново':'Сделать фото'} onPress={()=>void search(true)} disabled={busy}/>
    <Button secondary icon="image" title="Выбрать фото" onPress={()=>void search(false)} disabled={busy}/>
   </View>:<Label>В каталоге пока нет товаров с фотографиями.</Label>}
   {hasPhotos&&!photo&&!error&&<Label>Снимите один товар крупным планом. Поиск использует фото, уже сохранённые на устройстве.</Label>}
   {!!photo&&<Image source={{uri:photo}} accessibilityLabel="Фото для поиска" resizeMode="contain" style={{height:88,width:108,alignSelf:'center',borderRadius:10,backgroundColor:C.input}}/>}
   {!!progress&&<View accessibilityLiveRegion="polite" style={{flexDirection:'row',alignItems:'center',gap:8}}><ActivityIndicator color={C.green}/><Label>{progress}</Label></View>}
   {!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
   {results!==null&&<ScrollView style={{flexShrink:1}} contentContainerStyle={{gap:8}} keyboardShouldPersistTaps="handled">
    <Label>{results.length?(busy?'Предварительные совпадения':'Похожие товары'):unavailable?'Среди доступных фотографий совпадений нет.':'Похожие товары не найдены.'}</Label>
    {unavailable>0&&<Label>Фото недоступно локально: {unavailable}</Label>}
    {results.map(({product})=><Pressable accessibilityRole="button" accessibilityLabel={`Показать товар ${product.name}`} key={product.id} onPress={()=>onSelect(product)} style={[styles.productHead,{paddingVertical:8,borderBottomWidth:1,borderColor:C.line}]}>
     <ProductPhoto uri={product.photoUri} name={product.name} localAccountId={accountId}/>
     <View style={{flex:1,minWidth:0,gap:4}}><Text style={styles.bold}>{product.name}</Text><Label>{[product.article,product.category].filter(Boolean).join(' · ')}</Label></View>
     <Icon name="chevronRight" color={C.muted}/>
    </Pressable>)}
   </ScrollView>}
  </View></View>
 </Modal>;
}
