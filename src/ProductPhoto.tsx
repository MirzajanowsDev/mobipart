import React,{useEffect,useState} from 'react';
import {ActivityIndicator,Image,Modal,Pressable,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {SafeAreaView} from 'react-native-safe-area-context';
import {cachedProductPhoto,localProductPhoto} from './photoCache';
import {Button,Label,Icon,useTheme} from './ui';

function useProductPhoto(uri?:string,localAccountId?:string){
 const [broken,setBroken]=useState(false),[resolved,setResolved]=useState<string>();
 useEffect(()=>{let live=true;let release:(()=>void)|undefined;setBroken(false);setResolved(undefined);if(uri)void (localAccountId?localProductPhoto(uri,localAccountId):cachedProductPhoto(uri)).then(photo=>{if(live){release=photo.release;setResolved(photo.uri);}else photo.release();}).catch(()=>{if(live)setBroken(true);});return()=>{live=false;release?.();};},[uri,localAccountId]);
 return {resolved,broken,markBroken:()=>setBroken(true)};
}

export function ProductPhoto({uri,large=false,name='товар',showPlaceholderLabel=true,size=64,square=false,fit,neutral=false,onPreview,localAccountId}:{uri?:string;large?:boolean;name?:string;showPlaceholderLabel?:boolean;size?:number;square?:boolean;fit?:'contain'|'cover';neutral?:boolean;onPreview?:()=>void;localAccountId?:string}){
 const {C,isDark}=useTheme();
 const {resolved,broken,markBroken}=useProductPhoto(uri,localAccountId);
 const style={width:large?'100%' as const:size,height:large?(square?undefined:100):size,aspectRatio:large&&square?1:undefined,flexShrink:0,borderRadius:neutral?8:16,overflow:'hidden' as const,backgroundColor:neutral?C.bg:C.mint,alignItems:'center' as const,justifyContent:'center' as const};
 if(resolved&&!broken){
  const image=<Image accessibilityLabel={'Фото: '+name} source={{uri:resolved}} style={{width:'100%',height:'100%'}} resizeMode={fit||(large?'contain':'cover')} onError={markBroken}/>;
  if(onPreview)return <Pressable accessibilityRole="button" accessibilityLabel={'Увеличить фото: '+name} style={({pressed})=>[style,pressed&&{opacity:.78}]} onPress={onPreview}>{image}</Pressable>;
  return <View style={style}>{image}</View>;
 }
 if(!showPlaceholderLabel)return <View style={style}>
  <Image source={isDark?require('../assets/mobipart-transparent-dark.png'):require('../assets/mobipart-transparent.png')}
   accessible={false} resizeMode="contain" style={{width:'86%',height:'86%',maxWidth:180}}/>
 </View>;
 return <View style={style}><View style={{alignItems:'center',gap:6}}><Icon name={showPlaceholderLabel&&large?'camera':'box'} size={large?26:24}/>{large&&showPlaceholderLabel&&<Label>{broken?'Выберите новое фото':'Фото необязательно'}</Label>}</View></View>;
}

export function ProductPhotoPreview({uri,name,onClose,localAccountId}:{uri:string;name:string;onClose:()=>void;localAccountId?:string}){
 const {resolved,broken,markBroken}=useProductPhoto(uri,localAccountId);
 return <Modal visible presentationStyle="fullScreen" animationType="fade" onRequestClose={onClose}>
  <SafeAreaView accessibilityViewIsModal style={{flex:1,backgroundColor:'#101114'}}>
   <View style={{minHeight:60,flexDirection:'row',alignItems:'center',paddingHorizontal:16,paddingVertical:6,gap:12}}>
    <Text accessibilityRole="header" numberOfLines={2} style={{flex:1,color:'#fff',fontWeight:'600',fontSize:17}}>{name}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Закрыть просмотр фото" onPress={onClose} style={({pressed})=>({width:48,height:48,borderRadius:24,backgroundColor:pressed?'#4b4f56':'#2b2e34',alignItems:'center',justifyContent:'center'})}><Icon name="close" size={26} color="#fff"/></Pressable>
   </View>
   <View style={{flex:1,minHeight:0,alignItems:'center',justifyContent:'center',padding:12}}>
    {broken?<Text accessibilityRole="alert" style={{color:'#fff'}}>Не удалось загрузить фотографию</Text>:resolved?<Image accessibilityLabel={'Полноэкранное фото: '+name} source={{uri:resolved}} resizeMode="contain" style={{width:'100%',height:'100%'}} onError={markBroken}/>:<ActivityIndicator accessibilityLabel="Загрузка фотографии" color="#fff"/>}
   </View>
  </SafeAreaView>
 </Modal>;
}
export function PhotoEditor({uri,busy,onPick,onRemove}:{uri?:string;busy:boolean;onPick:(camera:boolean)=>void;onRemove?:()=>void}){
 return <View style={{gap:12}}><ProductPhoto uri={uri} large/><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
  <Button secondary disabled={busy} icon="camera" title="Камера" onPress={()=>onPick(true)}/>
  <Button secondary disabled={busy} icon="image" title="Галерея" onPress={()=>onPick(false)}/>
 </View>{!!uri&&onRemove&&<Button secondary disabled={busy} title="Удалить фото" onPress={onRemove}/>}<Label>Одно фото до 10 МБ · сжатие автоматически</Label></View>;
}
