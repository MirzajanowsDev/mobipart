import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Animated,Platform,Pressable,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {useEventListener} from 'expo';
import {useVideoPlayer,VideoView} from 'expo-video';

const source=require('../assets/intro.mp4');
export function Intro({onFinish}:{onFinish:()=>void}){
 const opacity=useRef(new Animated.Value(1)).current;
 const shade=useRef(new Animated.Value(0)).current;
 const finishing=useRef(false);
 const [showPlay,setShowPlay]=useState(false);
 const player=useVideoPlayer(source,video=>{video.loop=false;video.muted=Platform.OS==='web';video.play();});
 const finish=useCallback(()=>{
  if(finishing.current)return;finishing.current=true;
  Animated.sequence([
   Animated.timing(shade,{toValue:1,duration:350,useNativeDriver:true}),
   Animated.timing(opacity,{toValue:0,duration:450,useNativeDriver:true}),
  ]).start(({finished})=>{if(finished)onFinish();});
 },[onFinish,opacity,shade]);
 useEffect(()=>{player.play();},[player]);
 useEventListener(player,'playToEnd',finish);
 useEventListener(player,'playingChange',({isPlaying})=>{if(isPlaying)setShowPlay(false);});
 useEventListener(player,'statusChange',({status})=>{if(status==='error')finish();});
 useEffect(()=>{const timer=setTimeout(finish,30000);return()=>clearTimeout(timer);},[finish]);
 useEffect(()=>{if(Platform.OS!=='web')return;const timer=setTimeout(()=>{if(!player.playing)setShowPlay(true);},2500);return()=>clearTimeout(timer);},[player]);
 return <Animated.View accessibilityViewIsModal style={{position:'absolute',top:0,right:0,bottom:0,left:0,backgroundColor:'#000',opacity,alignItems:'center',justifyContent:'center'}}>
  <VideoView player={player} style={{width:'100%',height:'100%'}} contentFit="contain" nativeControls={false} playsInline/>
  <Animated.View pointerEvents="none" style={{position:'absolute',top:0,right:0,bottom:0,left:0,backgroundColor:'#000',opacity:shade}}/>
  {showPlay&&<Pressable accessibilityRole="button" accessibilityLabel="Запустить заставку" onPress={()=>{setShowPlay(false);player.play();}} style={{position:'absolute',alignSelf:'center',paddingVertical:12,paddingHorizontal:20,backgroundColor:'#000b',borderRadius:20}}><Text style={{color:'#fff',fontSize:16}}>Нажмите, чтобы запустить заставку</Text></Pressable>}
  <Pressable accessibilityRole="button" accessibilityLabel="Пропустить заставку" onPress={finish} style={{position:'absolute',right:20,top:30,paddingVertical:10,paddingHorizontal:15,backgroundColor:'#0009',borderRadius:20}}><Text style={{color:'#fff',fontSize:14}}>Пропустить</Text></Pressable>
 </Animated.View>;
}
