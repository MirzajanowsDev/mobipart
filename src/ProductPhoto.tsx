import React,{useEffect,useState} from 'react';
import {Image,Text,View} from 'react-native';
import {cachedProductPhoto} from './photoCache';
import {Button,Label,Icon,useTheme} from './ui';

export function ProductPhoto({uri,large=false,name='товар',showPlaceholderLabel=true,size=64,square=false,fit,neutral=false}:{uri?:string;large?:boolean;name?:string;showPlaceholderLabel?:boolean;size?:number;square?:boolean;fit?:'contain'|'cover';neutral?:boolean}){
 const {C,styles}=useTheme();
 const [broken,setBroken]=useState(false),[resolved,setResolved]=useState<string>();
 useEffect(()=>{let live=true;let release:(()=>void)|undefined;setBroken(false);setResolved(undefined);if(uri)void cachedProductPhoto(uri).then(photo=>{if(live){release=photo.release;setResolved(photo.uri);}else photo.release();}).catch(()=>{if(live)setBroken(true);});return()=>{live=false;release?.();};},[uri]);
 return <View style={{width:large?'100%':size,height:large?(square?undefined:100):size,aspectRatio:large&&square?1:undefined,flexShrink:0,borderRadius:neutral?8:16,overflow:'hidden',backgroundColor:neutral?C.bg:C.mint,alignItems:'center',justifyContent:'center'}}>
  {resolved&&!broken?<Image accessibilityLabel={'Фото: '+name} source={{uri:resolved}} style={{width:'100%',height:'100%'}} resizeMode={fit||(large?'contain':'cover')} onError={()=>setBroken(true)}/>:<View style={{alignItems:'center',gap:6}}><Icon name={showPlaceholderLabel&&large?'camera':'box'} size={large?26:24}/>{large&&showPlaceholderLabel&&<Label>{broken?'Выберите новое фото':'Фото необязательно'}</Label>}</View>}
 </View>;
}
export function PhotoEditor({uri,busy,onPick,onRemove}:{uri?:string;busy:boolean;onPick:(camera:boolean)=>void;onRemove:()=>void}){
 return <View style={{gap:12}}><ProductPhoto uri={uri} large/><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
  <Button secondary disabled={busy} icon="camera" title="Камера" onPress={()=>onPick(true)}/>
  <Button secondary disabled={busy} icon="image" title="Галерея" onPress={()=>onPick(false)}/>
 </View>{!!uri&&<Button secondary disabled={busy} title="Удалить фото" onPress={onRemove}/>}<Label>Одно фото до 10 МБ · сжатие автоматически</Label></View>;
}
