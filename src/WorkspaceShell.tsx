import type {Branch} from './branches';
import React,{useState} from 'react';
import {Image,Platform,Pressable,ScrollView,useWindowDimensions,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {design} from './designTokens';
import {Icon,useTheme} from './ui';

const items=[
 ['Главная','Главная','home'],['Продажи','Продажи','bag'],['Приёмка','Приёмка','intake'],['Товары','Товары','box'],
 ['Документы','Документы','draft'],['Отчёты','Отчёты','chart'],['Ещё','Ещё','more'],
];
export function WorkspaceShell({children,page,onNavigate,admin,storeName,address,login,offline,branches,currentBranch,onSwitchBranch}:{branches:Branch[];currentBranch?:string;onSwitchBranch:(id:string)=>void;children:React.ReactNode;page:string;onNavigate:(page:string)=>void;admin:boolean;storeName:string;address?:string;login:string;offline:boolean}){
 const {width}=useWindowDimensions(),{C,styles,mode,setMode,isDark}=useTheme();
 const [collapsed,setCollapsed]=useState(false);
 if(Platform.OS!=='web'||width<design.desktop.breakpoint)return <>{children}</>;
 const sidebar=collapsed?72:width>=1450?design.desktop.sidebar:220;
 return <View style={{flex:1,minHeight:0}}>
  <View nativeID="crm-desktop-header" style={{height:68,flexDirection:'row',alignItems:'center',borderBottomWidth:1,borderBottomColor:C.line,backgroundColor:C.white}}>
   <Pressable accessibilityRole="button" accessibilityLabel={collapsed?"Открыть боковое меню":"Свернуть боковое меню"} onPress={()=>setCollapsed(v=>!v)} style={{paddingHorizontal:16,paddingVertical:18}}><Text style={{color:C.ink,fontSize:23}}>☰</Text></Pressable><View style={{width:width>=1450?320:210,paddingHorizontal:8,justifyContent:'center'}}><View style={{width:200,height:52,overflow:'hidden'}}><Image source={isDark?require('../assets/mobipart-transparent-dark.png'):require('../assets/mobipart-transparent.png')} accessibilityLabel="MobiPart" resizeMode="contain" style={{width:200,height:112,marginTop:-30}}/></View></View>
   <View style={{flex:1,minWidth:0,paddingHorizontal:26,flexDirection:'row',alignItems:'center',gap:12}}><Icon name="box" size={24} color={C.ink}/><View style={{flex:1,minWidth:0}}><Text numberOfLines={1} style={{color:C.ink,fontSize:16,fontWeight:'700'}}>{storeName}</Text>{branches.length>1&&<View style={{flexDirection:'row',gap:8}}>{branches.map(b=><Pressable key={b.id} accessibilityRole="button" accessibilityLabel={'Выбрать '+b.name} onPress={()=>onSwitchBranch(b.id)}><Text style={{color:b.id===currentBranch?C.green:C.muted,fontSize:12}}>{b.name}</Text></Pressable>)}</View>}{!!address&&<Text numberOfLines={1} style={{color:C.muted,fontSize:12}}>{address}</Text>}</View></View>
   <View style={{flexDirection:'row',alignItems:'center',gap:18,paddingHorizontal:24}}><View style={{flexDirection:'row',alignItems:'center',gap:7}}><View style={{width:9,height:9,borderRadius:5,backgroundColor:offline?C.red:C.green}}/><Text style={{color:offline?C.red:C.green,fontSize:13}}>{offline?'Нет связи':'Онлайн'}</Text></View><Text numberOfLines={1} style={{color:C.ink,fontSize:14,fontWeight:'700',maxWidth:120}}>{login}</Text><Pressable accessibilityRole="button" accessibilityLabel="Переключить тему" onPress={()=>setMode(mode==='system'?'light':mode==='light'?'dark':'system')} style={{padding:8}}><Icon name="more" size={18} color={C.muted}/></Pressable></View>
  </View>
  <View style={{flex:1,flexDirection:'row',minHeight:0}}>
   <View accessibilityLabel="Основная навигация" style={{width:sidebar,backgroundColor:C.bg,borderRightWidth:1,borderRightColor:C.line}}>
    <ScrollView style={{flex:1}} contentContainerStyle={{paddingHorizontal:14,paddingTop:18,gap:6}}>
     {items.filter(([id])=>admin||!['Отчёты','Приёмка','Журнал операций'].includes(id)).map(([id,title,icon])=><Pressable key={id} accessibilityRole="button" accessibilityState={{selected:page===id}} accessibilityLabel={title} onPress={()=>onNavigate(id)} style={({pressed})=>({flexDirection:'row',alignItems:'center',gap:25,minHeight:60,paddingHorizontal:collapsed?8:20,borderRadius:8,borderLeftWidth:3,borderLeftColor:page===id?C.green:'transparent',backgroundColor:page===id?C.mint:pressed?C.white:'transparent'})}><Icon name={icon} size={23} color={page===id?C.green:C.ink}/>{!collapsed&&<Text style={{fontSize:width>=1450?19:16,fontWeight:page===id?'700':'400',color:page===id?C.green:C.ink,flexShrink:1}}>{title}</Text>}</Pressable>)}
    </ScrollView>
   </View>
   <View style={{flex:1,minWidth:0,minHeight:0}}>{children}</View>
  </View>
 </View>;
}
