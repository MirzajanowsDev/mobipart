import React,{useState} from 'react';
import {TextInput,View} from 'react-native';
import type {Contact} from './domain';
import {Label,Row,useTheme} from './ui';

export function SaleContactField({contacts,name,contactId,onChange}:{contacts:Contact[];name:string;contactId:string;onChange:(name:string,id:string)=>void}){
 const {C,styles}=useTheme();
 const [expanded,setExpanded]=useState(false);
 const query=contactId?'':name.trim().toLowerCase();
 const digits=query.replace(/\D/g,'');
 const matches=expanded?contacts.filter(c=>!c.archived&&(!query||c.name.toLowerCase().includes(query)||(digits&&/^[+\d\s().-]+$/.test(query)&&c.phone.replace(/\D/g,'').includes(digits)))).slice(0,12):[];
 return <View style={{gap:8}}>
  <Label>Имя покупателя для чека (необязательно)</Label>
  <TextInput accessibilityLabel="Имя покупателя для чека (необязательно)" placeholder="Введите имя или номер" placeholderTextColor={C.muted} style={styles.input}
   value={name} onFocus={()=>setExpanded(true)} onChangeText={value=>{onChange(value,'');setExpanded(true);}}/>
  {matches.map(c=><Row key={c.id} title={c.name} sub={c.phone} value={contactId===c.id?'Выбран':'Выбрать'} onPress={()=>{onChange(c.name,c.id);setExpanded(false);}}/>)}
  {expanded&&!!query&&!matches.length&&<Label>Совпадений нет. Можно оставить введённое имя.</Label>}
  {contactId&&<Label>Продажа и долг будут привязаны к выбранному контакту.</Label>}
 </View>;
}
