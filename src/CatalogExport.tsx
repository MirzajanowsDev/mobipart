import React,{useMemo,useRef,useState} from 'react';
import {ActivityIndicator,FlatList,Modal,Pressable,View} from 'react-native';
import {Text,TextInput} from './InterfaceTypography';
import type {Product} from './domain';
import {catalogPrice,selectCatalogProducts,type CatalogExportOptions,type CatalogPrice} from './catalog';
import {receiptMoney} from './receipt';
import {shareCatalog} from './shareCatalog';
import {ProductPhoto} from './ProductPhoto';
import {catalogCategoryFilter,groupCatalogCategories,type CatalogCategory} from './catalogView';
import {CatalogCategoryMenu} from './CatalogCategoryMenu';
import {Button,Title,Label,Icon,useTheme} from './ui';

export function CatalogExport({products,storeName,categories,onClose}:{products:Product[];storeName:string;categories:CatalogCategory[];onClose:()=>void}){
 const [format,setFormat]=useState<CatalogExportOptions['format']>('pdf');
 const [includePhotos,setIncludePhotos]=useState(true),[price,setPrice]=useState<CatalogPrice>('wholesale');
 const {C,styles}=useTheme();
 const [all,setAll]=useState(true),[selected,setSelected]=useState<Set<string>>(()=>new Set()),[search,setSearch]=useState('');
 const exportCategories=useMemo(()=>[...categories,...['Redmi','Samsung','iPhone'].filter(name=>!categories.some(c=>c.name.toLowerCase()===name.toLowerCase())).map(name=>({id:'pdf-brand-'+name,name,words:[name]}))],[categories]);
 const groups=useMemo(()=>groupCatalogCategories(exportCategories),[exportCategories]);
 const [category,setCategory]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[progress,setProgress]=useState('');
 const lock=useRef(false);
 const active=useMemo(()=>selectCatalogProducts(products),[products]);
 const categoryProducts=useMemo(()=>active.filter(catalogCategoryFilter(groups,category,categories)),[active,groups,category,categories]);

 const visible=useMemo(()=>{const q=search.trim().toLowerCase();return categoryProducts.filter(p=>(p.name+' '+p.code+' '+(p.article||'')+' '+p.category).toLowerCase().includes(q));},[categoryProducts,search]);
 const chosen=useMemo(()=>selectCatalogProducts(all?visible:categoryProducts,all?undefined:selected),[visible,categoryProducts,all,selected]);
 function toggle(id:string){setSelected(current=>{const next=new Set(current);if(next.has(id))next.delete(id);else next.add(id);return next;});setError('');}
 async function send(){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');setProgress(format==='pdf'?'Подготавливаем PDF…':'Подготавливаем Excel…');
  try{await shareCatalog(storeName,chosen,{format,includePhotos,price},(done,total)=>setProgress(`Подготовлено товаров: ${done} из ${total}`));}
  catch(e){setError(e instanceof Error?e.message:String(e));}
  finally{lock.current=false;setBusy(false);setProgress('');}
 }
 return <Modal visible transparent animationType="fade" onRequestClose={()=>{if(!busy)onClose();}}><View style={styles.modalScrim}><View style={{backgroundColor:C.white,borderRadius:18,padding:16,gap:12,maxHeight:'92%'}}>
  <View style={styles.calendarHeader}><Title>Экспорт каталога</Title><Pressable accessibilityRole="button" accessibilityLabel="Закрыть экспорт каталога" disabled={busy} style={styles.calendarNav} onPress={onClose}><Icon name="close"/></Pressable></View>
  <View style={styles.actions}><Button title="Все товары" secondary={!all} disabled={busy} onPress={()=>setAll(true)}/><Button title="Выбрать товары" secondary={all} disabled={busy} onPress={()=>setAll(false)}/></View>
  <View style={[styles.actions,{flexWrap:'wrap'}]}>
   <Button title="PDF" secondary={format!=='pdf'} disabled={busy} onPress={()=>setFormat('pdf')}/>
   <Button title="Excel" secondary={format!=='xlsx'} disabled={busy} onPress={()=>setFormat('xlsx')}/>
   <Button title="С фото" secondary={!includePhotos} disabled={busy} onPress={()=>setIncludePhotos(true)}/>
   <Button title="Без фото" secondary={includePhotos} disabled={busy} onPress={()=>setIncludePhotos(false)}/>
  </View>
  <View style={[styles.actions,{flexWrap:'wrap'}]}>
   <Button title="Оптовая" secondary={price!=='wholesale'} disabled={busy} onPress={()=>setPrice('wholesale')}/>
   <Button title="Дилерская" secondary={price!=='dealer'} disabled={busy} onPress={()=>setPrice('dealer')}/>
   <Button title="Без цен" secondary={price!=='none'} disabled={busy} onPress={()=>setPrice('none')}/>
  </View>
  <Label>{all?'Все товары каталога':'Отметьте товары для выгрузки'} · Выбрано: {chosen.length}</Label>
  <CatalogCategoryMenu groups={groups} selected={category} onSelect={setCategory} allLabel="Все категории" accessibilityLabel="Категория каталога"/>
  <TextInput placeholderTextColor={C.muted} accessibilityLabel="Поиск товаров для экспорта" placeholder="Название, артикул или штрихкод" value={search} onChangeText={setSearch} editable={!busy} style={styles.input}/>
  <FlatList data={visible} keyExtractor={p=>p.id} style={{flexShrink:1}} keyboardShouldPersistTaps="handled" initialNumToRender={8} extraData={{all,selected,includePhotos,price,busy}} ListEmptyComponent={<Label>{active.length?'Товары не найдены.':'В каталоге пока нет товаров.'}</Label>} renderItem={({item:p})=><Pressable disabled={all||busy} accessibilityRole={all?undefined:'checkbox'} accessibilityState={all?undefined:{checked:selected.has(p.id),disabled:busy}} accessibilityLabel={p.name} onPress={()=>toggle(p.id)} style={[styles.productHead,{paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line}]}>
   {!all&&<Text style={{fontSize:22,color:C.green}}>{selected.has(p.id)?'☑':'☐'}</Text>}{includePhotos&&!!p.photoUri&&<ProductPhoto uri={p.photoUri} name={p.name}/>}<View style={{flex:1,minWidth:0,gap:4}}><Text style={styles.bold}>{p.name}</Text>{price!=='none'&&<Label>{receiptMoney(catalogPrice(p,price))} сом</Label>}</View>
  </Pressable>}/>
  {!!error&&<Text style={styles.error}>{error}</Text>}{busy&&<View style={{flexDirection:'row',alignItems:'center',gap:8}}><ActivityIndicator color={C.green}/><Label>{progress}</Label></View>}
  <Button title={busy?'Подождите…':`Выгрузить ${format==='pdf'?'PDF':'Excel'} · ${chosen.length}`} disabled={busy||!chosen.length} onPress={()=>void send()}/>
 </View></View></Modal>;
}
