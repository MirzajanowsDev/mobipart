import React,{useState} from 'react';
import {Modal,ScrollView,Pressable,View} from 'react-native';
import {Text,TextInput} from './InterfaceTypography';
import {Button,Card,Icon,Label,useTheme} from './ui';

const parseDate=(value:string)=>{const [year,month,date]=value.split('-').map(Number);return new Date(year,month-1,date,12);};
const dateValue=(date:Date)=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const monthTitle=(date:Date)=>new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric'}).format(date);

export function DateTimeField({label,date,time,onChange,showTime=true}:{label:string;date:string;time:string;showTime?:boolean;onChange:(date:string,time:string)=>void}){
 const {C,styles}=useTheme();
 const [visible,setVisible]=useState(false),[cursor,setCursor]=useState(()=>parseDate(date)),[draftDate,setDraftDate]=useState(date),[draftTime,setDraftTime]=useState(time);
 function open(){setDraftDate(date);setDraftTime(time);setCursor(parseDate(date));setVisible(true);}
 const first=new Date(cursor.getFullYear(),cursor.getMonth(),1,12),offset=(first.getDay()+6)%7,count=new Date(cursor.getFullYear(),cursor.getMonth()+1,0).getDate();
 const cells=Array.from({length:Math.ceil((offset+count)/7)*7},(_,index)=>{const day=index-offset+1;return day>0&&day<=count?day:null;});
 function save(){const [h,m]=draftTime.split(':').map(Number);if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(draftTime)||h>23||m>59)return;onChange(draftDate,draftTime);setVisible(false);}
 return <>
  <View style={{gap:7}}><Label>{label}</Label><Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${date}${showTime?" "+time:""}`} onPress={open} style={styles.dateField}><Text style={styles.dateFieldText}>{date.split('-').reverse().join('.')}{showTime?' · '+time:''}</Text><Text style={styles.dateFieldIcon}>▦</Text></Pressable></View>
  <Modal visible={visible} transparent animationType="fade" onRequestClose={()=>setVisible(false)}>
   <View style={styles.modalScrim}><View style={{width:'100%',maxWidth:420,alignSelf:'center',maxHeight:'100%'}}><ScrollView style={{flexShrink:1}} keyboardShouldPersistTaps="handled"><Card><View style={styles.calendarHeader}><Pressable accessibilityRole="button" accessibilityLabel="Предыдущий месяц" onPress={()=>setCursor(new Date(cursor.getFullYear(),cursor.getMonth()-1,1,12))} style={styles.calendarNav}><Icon name="chevronLeft"/></Pressable><Text style={styles.calendarTitle}>{monthTitle(cursor)}</Text><Pressable accessibilityRole="button" accessibilityLabel="Следующий месяц" onPress={()=>setCursor(new Date(cursor.getFullYear(),cursor.getMonth()+1,1,12))} style={styles.calendarNav}><Icon name="chevronRight"/></Pressable></View>
    <View style={styles.calendarGrid}>{['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(day=><Text key={day} style={styles.weekday}>{day}</Text>)}{cells.map((number,index)=>{if(number===null)return <View key={`empty-${index}`} style={styles.calendarDay}/>;const value=dateValue(new Date(cursor.getFullYear(),cursor.getMonth(),number,12)),selected=value===draftDate;return <Pressable key={value} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>setDraftDate(value)} style={[styles.calendarDay,selected&&styles.calendarSelected]}><Text style={[styles.calendarDayText,selected&&styles.calendarSelectedText]}>{number}</Text></Pressable>;})}</View>
    {showTime&&<View style={styles.timeRow}><View style={{flex:1,gap:6}}><Label>Время напоминания · 24 часа</Label><TextInput placeholderTextColor={C.muted} accessibilityLabel="Время напоминания, часы и минуты" value={draftTime} onChangeText={raw=>setDraftTime(raw.replace(/[^0-9:]/g,'').slice(0,5))} placeholder="09:00" keyboardType="numbers-and-punctuation" maxLength={5} style={styles.input}/></View></View>}
    <Label>Выбрано: {draftDate.split('-').reverse().join('.')}{showTime?' в '+draftTime:''}</Label><View style={styles.actions}><Button secondary title="Отмена" onPress={()=>setVisible(false)}/><Button title="Сохранить" onPress={save}/></View>
   </Card></ScrollView></View></View>
  </Modal>
 </>;
}
