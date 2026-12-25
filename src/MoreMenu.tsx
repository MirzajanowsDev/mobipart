import React from 'react';
import {Pressable,View} from 'react-native';
import {Text,TextInput} from './InterfaceTypography';
import {Icon,Label,useTheme} from './ui';

export type MenuItem={title:string;icon:string;onPress:()=>void;count?:number;detail?:string;profile?:string;keywords?:string};
const tint:Record<string,string>={person:'#5776CB',draft:'#3179D4',bell:'#D44053',plus:'#19824A',journal:'#6154C7',chart:'#248644',restore:'#69718A',arrows:'#1683BA',box:'#99622C',settings:'#686F7B',image:'#6C55BF',lock:'#626C84',edit:'#2775B9'};

export function MoreGroup({title,items}:{title?:string;items:MenuItem[]}){
 const {C,styles,isDark,ios}=useTheme();
 const accent=isDark?'#79B8FF':'#1672C4';
 if(!items.length)return null;
 return <View style={{gap:6}}>
  {title&&<View style={{paddingHorizontal:12}}><Label>{title}</Label></View>}
  <View style={{backgroundColor:C.white,borderRadius:ios?25:14,borderWidth:ios?0:1,borderColor:C.line,overflow:'hidden'}}>
   {items.map((item,index)=><Pressable key={item.title} accessibilityRole="button" accessibilityLabel={item.title} onPress={item.onPress}
    {...(ios?{dataSet:{settingsRow:'ios'}}:{})}
    style={({pressed})=>({minHeight:item.profile?76:ios?52:46,flexDirection:'row',alignItems:'center',paddingHorizontal:ios?15:14,gap:12,backgroundColor:pressed?C.input:C.white})}>
    {item.profile?<View style={{height:46,width:46,borderRadius:23,backgroundColor:'#596FB1',alignItems:'center',justifyContent:'center'}}>
     <Text style={{fontSize:18,fontWeight:'700',color:'#fff'}}>{item.profile}</Text>
    </View>:ios?<View style={{width:30,height:30,borderRadius:8,backgroundColor:tint[item.icon]||accent,alignItems:'center',justifyContent:'center'}}>
     <Icon name={item.icon} size={17} color="#fff"/>
    </View>:<Icon name={item.icon} size={20} color={accent}/>}
    <View style={{flex:1,minWidth:0,minHeight:item.profile?76:ios?52:46,flexDirection:'row',alignItems:'center',gap:8,borderBottomWidth:index<items.length-1?1:0,borderBottomColor:C.line}}>
     <View style={{flex:1,minWidth:0,paddingVertical:6}}>
      <Text style={[styles.bold,{fontSize:item.profile?19:ios?16:15,fontWeight:item.profile?'700':'500'}]}>{item.title}</Text>
      {!!item.detail&&<Label>{item.detail}</Label>}
     </View>
     {!!item.count&&<View style={ios?{paddingHorizontal:6,minWidth:20,minHeight:20,borderRadius:10,backgroundColor:'#BE2445',alignItems:'center',justifyContent:'center'}:undefined}>
      <Text style={{color:ios?'#fff':accent,fontSize:12,fontWeight:'700'}}>{item.count}</Text>
     </View>}
     <Icon name="chevronRight" size={15} color={C.muted}/>
    </View>
   </Pressable>)}
  </View>
 </View>;
}

export function SettingsSearch({value,onChange}:{value:string;onChange:(value:string)=>void}){
 const {C,styles}=useTheme();
 return <View nativeID="crm-settings-search" style={{flexDirection:'row',alignItems:'center',minHeight:48,paddingHorizontal:14,gap:9,borderRadius:24,backgroundColor:C.white,borderWidth:1,borderColor:C.line}}>
  <Icon name="search" size={20} color={C.ink}/>
  <TextInput accessibilityLabel="Поиск по настройкам" placeholder="Поиск" placeholderTextColor={C.muted} value={value} onChangeText={onChange}
   returnKeyType="search" autoCapitalize="none" autoCorrect={false} style={[styles.input,{flex:1,minWidth:0,minHeight:44,paddingHorizontal:0,paddingVertical:4,borderWidth:0,backgroundColor:'transparent'}]}/>
  {!!value&&<Pressable accessibilityRole="button" accessibilityLabel="Очистить поиск" onPress={()=>onChange('')} style={{width:30,minHeight:40,justifyContent:'center',alignItems:'center'}}><Icon name="close" size={17} color={C.muted}/></Pressable>}
 </View>;
}
