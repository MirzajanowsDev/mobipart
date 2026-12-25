import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {ActivityIndicator,Modal,Pressable,ScrollView,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {type Product,type Store} from './domain';
import {activityActor,activityValue} from './activity';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {supabase} from './supabase';
import {Button,Card,Icon,Label,Title,useTheme} from './ui';

type HistoryEntry={id:number;at:string;actorLabel?:string|null;action:string;changes:Record<string,{before?:unknown;after?:unknown}>};
const date=(at:string)=>new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Bishkek',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(at));
export function ProductHistory({product,store,onClose}:{product:Product;store:Store;onClose:()=>void}){
 const {C,styles}=useTheme(),{format}=useCurrencyDisplay();
 const [entries,setEntries]=useState<HistoryEntry[]>([]),[cursor,setCursor]=useState<number|null>(null),[more,setMore]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const load=useCallback(async(before:number|null)=>{
  setLoading(true);setError('');
  try{const {data,error}=await supabase.rpc('mobipart_product_history',{p_product_id:product.id,p_before_id:before});if(error)throw error;if(!Array.isArray(data))throw Error('Не удалось получить историю');
   const page=data.slice(0,50) as HistoryEntry[];setEntries(current=>before===null?page:[...current,...page]);setMore(data.length>50);setCursor(page.length?page[page.length-1].id:null);
  }catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить историю товара');}finally{setLoading(false);}
 },[product.id]);
 useEffect(()=>{void load(null);},[load]);
 const movements=useMemo(()=>store.movements.flatMap(m=>(m.lines||[]).filter(l=>l.productId===product.id).map((line,index)=>({movement:m,line,key:m.id+':'+index}))).reverse(),[store.movements,product.id]);
 return <Modal visible transparent animationType="fade" onRequestClose={onClose}><View style={styles.modalScrim}><View style={{width:'100%',maxWidth:780,maxHeight:'92%',alignSelf:'center',backgroundColor:C.bg,borderRadius:16,overflow:'hidden'}}>
  <View style={styles.header}><View style={{flex:1,minWidth:0}}><Title>История товара</Title><Label>{product.name}</Label></View><Pressable accessibilityRole="button" accessibilityLabel="Закрыть историю товара" onPress={onClose} style={{padding:15}}><Icon name="close" color={C.muted}/></Pressable></View>
  <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
   <Card><Title>Движения товара</Title><Label>Приёмки, продажи, возвраты и передачи, сохранённые в документах этого филиала.</Label>{!movements.length&&<Label>Движения по документам не найдены.</Label>}{movements.map(({movement:m,line,key})=><View key={key} style={{paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line,gap:3}}><Text style={styles.bold}>{m.documentNumber||m.title}{m.voided?' · Аннулировано':''}</Text><Label>{date(m.at)} · {m.title}{m.customerName?' · '+m.customerName:''}</Label><Label>{line.qty} {line.unit||'шт.'} · за единицу {format(line.price)}</Label></View>)}</Card>
   <Card><Title>Изменения карточки</Title><Label>Название, цены, остаток и другие сведения, записанные в журнале.</Label>{!entries.length&&!loading&&!error&&<Label>Записей об изменениях пока нет.</Label>}{entries.map(entry=><View key={entry.id} style={{paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line,gap:3}}><Text style={styles.bold}>{entry.action} · {date(entry.at)}</Text><Label>Кто: {activityActor(entry.actorLabel)}</Label>{Object.entries(entry.changes||{}).map(([key,value])=><Label key={key}>{key}: {activityValue(key,value.before)} → {activityValue(key,value.after)}</Label>)}</View>)}{loading&&<ActivityIndicator color={C.green}/>} {!!error&&<Text style={styles.error}>{error}</Text>}{!!error&&<Button secondary title="Повторить" disabled={loading} onPress={()=>void load(cursor)}/>} {more&&<Button secondary title="Показать более ранние изменения" disabled={loading||cursor===null} onPress={()=>void load(cursor)}/>}</Card>
   <Label>Показаны только сведения, которые сохранились в документах и журнале изменений.</Label>
  </ScrollView>
 </View></View></Modal>;
}
