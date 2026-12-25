import React from 'react';
import {Image,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {useTheme} from './ui';
export function StoreBrand({name='Mobipart'}:{name?:string}){
 const {C}=useTheme();
 return <View style={{flexDirection:'row',alignItems:'center',gap:10}}><Image source={require('../assets/market-icon.png')} accessibilityLabel="Логотип магазина" style={{width:40,height:40,borderRadius:9}} resizeMode="contain"/><Text style={{color:C.ink,fontSize:17,fontWeight:'700',flexShrink:1}}>{name}</Text></View>;
}
