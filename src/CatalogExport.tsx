import React,{useMemo,useRef,useState} from 'react';
import {ActivityIndicator,FlatList,Modal,Pressable,Text,TextInput,View} from 'react-native';
import type {Product} from './domain';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {selectCatalogProducts} from './catalog';
import {shareCatalog} from './shareCatalog';
import {ProductPhoto} from './ProductPhoto';
import {Button,Title,Label,Icon,useTheme} from './ui';

export function CatalogExport({products,storeName,onClose}:{products:Product[];storeName:string;onClose:()=>void}){
 const {format}=useCurrencyDisplay();
 const {C,styles}=useTheme();
 const [all,setAll]=useState(true),[showPrices,setShowPrices]=useState(true),[selected,setSelected]=useState<Set<string>>(()=>new Set()),[search,setSearch]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[progress,setProgress]=useState('');
 const lock=useRef(false);
 const active=useMemo(()=>selectCatalogProducts(products),[products]);
 const chosen=useMemo(()=>selectCatalogProducts(products,all?undefined:selected),[products,all,selected]);
 const visible=useMemo(()=>{const q=search.trim().toLowerCase();return active.filter(p=>(p.name+' '+p.code+' '+(p.article||'')+' '+p.category).toLowerCase().includes(q));},[active,search]);
 function toggle(id:string){setSelected(current=>{const next=new Set(current);if(next.has(id))next.delete(id);else next.add(id);return next;});setError('');}
 async function send(){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');setProgress('Подготавливаем PDF…');
  try{await shareCatalog(storeName,chosen,showPrices,(done,total)=>setProgress(`Подготовлено товаров: ${done} из ${total}`));}
  catch(e){setError(e instanceof Error?e.message:String(e));}
  finally{lock.current=false;setBusy(false);setProgress('');}
 }
 return <Modal visible transparent animationType="fade" onRequestClose={()=>{if(!busy)onClose();}}><View style={styles.modalScrim}><View style={{backgroundColor:C.white,borderRadius:18,padding:16,gap:12,maxHeight:'92%'}}>
  <View style={styles.calendarHeader}><Title>Каталог товаров PDF</Title><Pressable accessibilityRole="button" accessibilityLabel="Закрыть каталог PDF" disabled={busy} style={styles.calendarNav} onPress={onClose}><Icon name="close"/></Pressable></View>
  <View style={styles.actions}><Button title="Все товары" secondary={!all} disabled={busy} onPress={()=>setAll(true)}/><Button title="Выбрать товары" secondary={all} disabled={busy} onPress={()=>setAll(false)}/></View>
  <View style={styles.actions}><Button title="С ценами" secondary={!showPrices} disabled={busy} onPress={()=>setShowPrices(true)}/><Button title="Без цен" secondary={showPrices} disabled={busy} onPress={()=>setShowPrices(false)}/></View>
  <Label>{all?'Все товары каталога':'Отметьте товары для отправки'} · В PDF: {chosen.length}{showPrices?' · Цена продажи':''}</Label>
  <TextInput placeholderTextColor={C.muted} accessibilityLabel="Поиск товаров для PDF" placeholder="Название, артикул или штрихкод" value={search} onChangeText={setSearch} editable={!busy} style={styles.input}/>
  <FlatList data={visible} keyExtractor={p=>p.id} style={{flexShrink:1}} keyboardShouldPersistTaps="handled" initialNumToRender={8} extraData={{all,selected,showPrices,busy}} ListEmptyComponent={<Label>{active.length?'Товары не найдены.':'В каталоге пока нет товаров.'}</Label>} renderItem={({item:p})=><Pressable disabled={all||busy} accessibilityRole={all?undefined:'checkbox'} accessibilityState={all?undefined:{checked:selected.has(p.id),disabled:busy}} accessibilityLabel={p.name} onPress={()=>toggle(p.id)} style={[styles.productHead,{paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line}]}>
   {!all&&<Text style={{fontSize:22,color:C.green}}>{selected.has(p.id)?'☑':'☐'}</Text>}<ProductPhoto uri={p.photoUri} name={p.name}/><View style={{flex:1,minWidth:0,gap:4}}><Text style={styles.bold}>{p.name}</Text><Label>{p.category}{p.code?' · '+p.code:''}</Label>{!!p.article&&<Label>Артикул: {p.article}</Label>}{showPrices&&<Text style={styles.bold}>{format(p.price)}</Text>}</View>
  </Pressable>}/>
  {!!error&&<Text style={styles.error}>{error}</Text>}{busy&&<View style={{flexDirection:'row',alignItems:'center',gap:8}}><ActivityIndicator color={C.green}/><Label>{progress}</Label></View>}
  <Button title={busy?'Подождите…':`PDF / отправить · ${chosen.length}`} disabled={busy||!chosen.length} onPress={()=>void send()}/>
 </View></View></Modal>;
}
