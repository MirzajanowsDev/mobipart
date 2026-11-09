import React,{useEffect,useRef,useState} from 'react';
import {Platform,View} from 'react-native';
import {CameraView} from 'expo-camera';
import {Button,Label} from './ui';

export function ScannerCamera({torch,onScan}:{torch:boolean;onScan:(data:string)=>void}){
 const preview=useRef<View>(null);
 const [attempt,setAttempt]=useState(0),[error,setError]=useState('');
 const web=Platform.OS==='web';

 function videoElement(){
  return (preview.current as unknown as HTMLElement|null)?.querySelector('video');
 }

 useEffect(()=>{
  if(!web)return;
  const video=videoElement();
  if(!video)return;
  let active=true;
  const play=()=>{
   if(!video.srcObject)return;
   video.muted=true;
   video.playsInline=true;
   void video.play().catch(()=>{
    if(active)setError('Предпросмотр не запустился. Нажмите «Обновить изображение».');
   });
  };
  const ready=()=>setError('');
  const resume=()=>{if(document.visibilityState==='visible'&&video.paused)play();};
  video.addEventListener('loadedmetadata',play);
  video.addEventListener('playing',ready);
  document.addEventListener('visibilitychange',resume);
  play();
  return ()=>{
   active=false;
   video.removeEventListener('loadedmetadata',play);
   video.removeEventListener('playing',ready);
   document.removeEventListener('visibilitychange',resume);
  };
 },[attempt,web]);

 function refreshPreview(){
  const video=videoElement();
  const stream=video?.srcObject;
  setError('');
  if(!video||!(stream instanceof MediaStream)||!stream.getVideoTracks().some(track=>track.readyState==='live')){
   setAttempt(value=>value+1);
   return;
  }
  video.srcObject=null;
  video.srcObject=stream;
  void video.play().catch(()=>setAttempt(value=>value+1));
 }

 return <>
  <View ref={preview} style={{width:'100%',height:330,minHeight:330,flexShrink:0,backgroundColor:'#000'}}>
   <CameraView key={attempt} style={{position:'absolute',top:0,left:0,width:'100%',height:'100%'}}
    facing="back" enableTorch={torch} barcodeScannerSettings={{barcodeTypes:['qr','ean13','ean8','code128']}}
    onBarcodeScanned={({data})=>onScan(data)}
    onMountError={()=>setError('Не удалось запустить камеру. Проверьте разрешение или введите код вручную.')}/>
  </View>
  {!!error&&<Label>{error}</Label>}
  {web&&<Button secondary title="Обновить изображение" onPress={refreshPreview}/>}
 </>;
}
