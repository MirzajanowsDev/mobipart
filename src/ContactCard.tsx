import React from 'react';
import {Text,View} from 'react-native';
import {type Contact} from './domain';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {ActionMenu,Button,Card,Label,Title,useTheme} from './ui';

export function ContactCard({contact:c,receivable,payable,admin,busy,onEdit,onDelete,onConsent,onHistory,onActivity}:{contact:Contact;receivable:number;payable:number;admin:boolean;busy:boolean;onEdit:()=>void;onDelete:()=>void;onConsent:()=>void;onHistory:(side:'receivable'|'payable')=>void;onActivity:()=>void}){
 const {format}=useCurrencyDisplay();
 const {C,styles}=useTheme();
 return <Card><View style={{flexDirection:'row',alignItems:'flex-start',gap:12}}><View style={{flex:1,minWidth:0,gap:5}}><Title>{c.name}</Title><Label>{c.phone||'Телефон не указан'}</Label>{!!c.note&&<Label>{c.note}</Label>}</View>{admin&&<ActionMenu accessibilityLabel={'Действия контакта: '+c.name} items={[
  {icon:'edit',label:'Изменить',onPress:onEdit,disabled:busy},
  {icon:'bell',label:c.whatsappConsent?'Отключить WhatsApp':'Согласие на WhatsApp',onPress:onConsent,disabled:busy},
  {icon:'trash',label:'Удалить',destructive:true,onPress:onDelete,disabled:busy},
 ]}/>}</View>
 <Button secondary title="Сводка операций" onPress={onActivity}/>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:16,borderTopWidth:1,borderTopColor:C.line,paddingTop:12}}>{([
  ['receivable','Нам должен',receivable],['payable','Мы должны',payable],
 ] as const).map(([side,title,value])=><View key={side} style={{flex:1,flexBasis:220,minWidth:0,gap:8}}><Label>{title}</Label><Text style={[styles.metricValue,{fontSize:22}]}>{format(value)}</Text><Button secondary title={'История · '+title.toLowerCase()} onPress={()=>onHistory(side)}/></View>)}</View>
 {admin&&<Label>WhatsApp: {c.whatsappConsent?'согласие на напоминания есть':'согласие не отмечено'}</Label>}
 </Card>;
}
