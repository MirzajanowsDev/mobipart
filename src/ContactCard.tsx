import React from 'react';
import {Pressable,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {type Contact} from './domain';
import {ActionMenu,Card,Icon,Label,useTheme} from './ui';

export function ContactCard({contact:c,admin,busy,onEdit,onDelete,onConsent,onActivity}:{contact:Contact;admin:boolean;busy:boolean;onEdit:()=>void;onDelete:()=>void;onConsent:()=>void;onActivity:()=>void}){
 const {C,styles}=useTheme();
 return <Card><View style={{flexDirection:'row',alignItems:'center',gap:8}}>
  <Pressable accessibilityRole="button" accessibilityLabel={'Открыть контакт '+c.name} onPress={onActivity} style={({pressed})=>({flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:12,opacity:pressed?.7:1})}>
   <View style={{width:42,height:42,borderRadius:21,backgroundColor:C.mint,alignItems:'center',justifyContent:'center'}}><Text style={[styles.bold,{color:C.green,fontSize:18}]}>{c.name.trim().charAt(0).toLocaleUpperCase()}</Text></View>
   <View style={{flex:1,minWidth:0,gap:3}}><Text style={styles.bold} numberOfLines={1}>{c.name}</Text><Label>{c.phone||'Телефон не указан'}</Label></View>
   <Icon name="chevronRight" size={18} color={C.muted}/>
  </Pressable>
  {admin&&<ActionMenu compact accessibilityLabel={'Действия контакта: '+c.name} items={[
   {icon:'edit',label:'Изменить',onPress:onEdit,disabled:busy},
   {icon:'bell',label:c.whatsappConsent?'Отключить WhatsApp':'Согласие на WhatsApp',onPress:onConsent,disabled:busy},
   {icon:'trash',label:'Удалить',destructive:true,onPress:onDelete,disabled:busy},
  ]}/>}
 </View></Card>;
}
