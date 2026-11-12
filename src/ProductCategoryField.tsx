import React,{useEffect,useRef,useState} from 'react';
import {Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import {type CatalogCategory} from './catalogView';
import {Label,useTheme} from './ui';

export function ProductCategoryField({categories,value,onChange}:{categories:CatalogCategory[];value:string;onChange:(value:string)=>void}){
 const {C,styles}=useTheme();const [expanded,setExpanded]=useState(false);const blurTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 useEffect(()=>()=>{if(blurTimer.current)clearTimeout(blurTimer.current);},[]);
 const normalized=value.trim().toLocaleLowerCase();
 const selected=categories.some(category=>category.name.toLocaleLowerCase()===normalized);
 const query=selected||normalized==='прочее'?'':normalized;
 const matches=categories.filter(category=>!query||category.name.toLocaleLowerCase().includes(query));
 return <View style={{gap:7,position:'relative',zIndex:30}}><Label>Категория</Label><TextInput accessibilityLabel="Категория товара" placeholder="Выберите категорию" placeholderTextColor={C.muted} value={value} onFocus={()=>{if(blurTimer.current)clearTimeout(blurTimer.current);setExpanded(true);}} onBlur={()=>{blurTimer.current=setTimeout(()=>setExpanded(false),180);}} onChangeText={text=>{onChange(text);setExpanded(true);}} style={styles.input} autoCapitalize="sentences" onSubmitEditing={()=>setExpanded(false)} onKeyPress={event=>{if(event.nativeEvent.key==='Escape')setExpanded(false);}}/>
  {expanded&&<View style={{position:'absolute',bottom:62,left:0,right:0,zIndex:31,elevation:12,maxHeight:250,borderWidth:1,borderColor:C.line,borderRadius:10,overflow:'hidden',backgroundColor:C.white,shadowColor:'#000',shadowOpacity:.2,shadowRadius:8,shadowOffset:{width:0,height:3}}}><View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',paddingHorizontal:12,paddingVertical:8}}><Text style={{color:C.muted,fontSize:12}}>Выберите категорию</Text><Pressable accessibilityRole="button" accessibilityLabel="Закрыть список категорий" onPress={()=>setExpanded(false)} hitSlop={8}><Text style={{color:C.green,fontSize:18}}>×</Text></Pressable></View><ScrollView nestedScrollEnabled keyboardShouldPersistTaps="always" style={{maxHeight:205}}>{matches.map(category=><Pressable key={category.id} accessibilityRole="button" accessibilityLabel={'Выбрать категорию '+category.name} onPress={()=>{onChange(category.name);setExpanded(false);}} style={({pressed})=>({paddingHorizontal:12,paddingVertical:10,backgroundColor:pressed?C.mint:C.white,borderBottomWidth:1,borderBottomColor:C.line})}><Text style={{color:C.ink,fontSize:14}}>{category.name}</Text></Pressable>)}{!matches.length&&<Text style={{color:C.muted,padding:10,fontSize:13}}>Категория не найдена. Можно оставить своё название.</Text>}</ScrollView></View>}
 </View>;
}
