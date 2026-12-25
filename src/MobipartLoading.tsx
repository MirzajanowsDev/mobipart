import React,{useEffect,useRef,useState} from 'react';
import {AccessibilityInfo,Animated,Easing,Image,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {Label,useTheme} from './ui';

export function MobipartLoading(){
 const {C,styles,isDark}=useTheme();
 const progress=useRef(new Animated.Value(0)).current;
 const [reduceMotion,setReduceMotion]=useState(true);

 useEffect(()=>{
  let active=true;
  void AccessibilityInfo.isReduceMotionEnabled().then(value=>{if(active)setReduceMotion(value);}).catch(()=>{});
  const subscription=AccessibilityInfo.addEventListener('reduceMotionChanged',setReduceMotion);
  return ()=>{active=false;subscription.remove();};
 },[]);
 useEffect(()=>{
  if(reduceMotion){progress.setValue(0);return;}
  const animation=Animated.loop(Animated.sequence([
   Animated.timing(progress,{toValue:1,duration:740,easing:Easing.inOut(Easing.quad),useNativeDriver:true,isInteraction:false}),
   Animated.timing(progress,{toValue:0,duration:740,easing:Easing.inOut(Easing.quad),useNativeDriver:true,isInteraction:false}),
  ]));
  animation.start();
  return ()=>animation.stop();
 },[progress,reduceMotion]);

 return <SafeAreaView style={[styles.root,{alignItems:'center',justifyContent:'center',gap:14}]}>
  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{width:232,height:62,overflow:'hidden'}}>
   <Image source={isDark?require('../assets/mobipart-transparent-dark.png'):require('../assets/mobipart-transparent.png')}
    resizeMode="contain" style={{width:232,height:130,marginTop:-34}}/>
  </View>
  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{width:124,height:4,borderRadius:2,backgroundColor:C.line,overflow:'hidden'}}>
   <Animated.View style={{width:44,height:4,borderRadius:2,backgroundColor:C.accent,
    transform:[{translateX:reduceMotion?40:progress.interpolate({inputRange:[0,1],outputRange:[0,80]})}]}}/>
  </View>
  <View accessibilityLiveRegion="polite"><Label>Загружаем Mobipart…</Label></View>
 </SafeAreaView>;
}
