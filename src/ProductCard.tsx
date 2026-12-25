import React,{memo} from 'react';
import {GestureResponderEvent,Platform,Pressable,useWindowDimensions,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {type Product} from './domain';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {ProductPhoto} from './ProductPhoto';
import {ActionMenu,Icon,Label,type MenuAction,useTheme} from './ui';
import {design} from './designTokens';
import {counterColumns} from './catalogView';

type Props={catalogWidth?:number;product:Product;layout?:'list'|'grid';selling:boolean;returning?:boolean;admin:boolean;showStock?:boolean;showPhotos?:boolean;quantity:number;onAdd:(id:string,fromX:number,fromY:number)=>void;onEdit:(product:Product)=>void;onPreviewPhoto?:(product:Product)=>void;localPhotoAccountId?:string;onCopy?:(product:Product)=>void;onPrintLabel?:(product:Product)=>void;onHistory:(product:Product)=>void;onPurchase:(product:Product)=>void;onArchive:(product:Product,archived:boolean)=>void};

export const ProductCard=memo(function ProductCard({product:p,catalogWidth,layout='list',selling,returning=false,admin,showStock=true,showPhotos=true,quantity,onAdd,onEdit,onPreviewPhoto,localPhotoAccountId,onCopy,onPrintLabel,onHistory,onPurchase,onArchive}:Props){
 const {format}=useCurrencyDisplay();
 const {C,styles}=useTheme();
 const {width}=useWindowDimensions();
 const column=counterColumns(catalogWidth??width),{spacious}=column;
 const previewPhoto=onPreviewPhoto?()=>onPreviewPhoto(p):undefined;
 const restorable=!p.archivedAt||Date.now()-Date.parse(p.archivedAt)<30*86400000;
 function handleAdd(e:GestureResponderEvent){onAdd(p.id,e.nativeEvent.pageX,e.nativeEvent.pageY);}
 const addDisabled=!returning&&p.stock<=quantity;
 const addAction:MenuAction={icon:'plus',label:'В корзину',disabled:addDisabled,onPress:()=>onAdd(p.id,0,0)};
 const historyAction:MenuAction={icon:'chart',label:'История товара',onPress:()=>onHistory(p)};
 const actions:MenuAction[]=selling?[addAction]:!admin?(p.archived?[]:[{icon:'edit',label:'Изменить фото и штрихкод',onPress:()=>onEdit(p)}]):p.archived?[historyAction,{icon:'restore',label:restorable?'Восстановить':'Срок истёк',disabled:!restorable,onPress:()=>onArchive(p,false)}]:[
  historyAction,
  {icon:'edit',label:'Изменить',onPress:()=>onEdit(p)},
  ...(onCopy?[{icon:'draft' as const,label:'Копировать товар',onPress:()=>onCopy(p)}]:[]),
  ...(onPrintLabel?[{icon:'draft' as const,label:'Печать этикетки',onPress:()=>onPrintLabel(p)}]:[]),
  {icon:'plus',label:'Пополнить',onPress:()=>onPurchase(p)},
  {icon:'trash',label:'В корзину',destructive:true,onPress:()=>onArchive(p,true)},
 ];
 if(Platform.OS==='web'&&selling&&layout==='list'&&width>=design.desktop.breakpoint)return <View style={{backgroundColor:C.white,borderLeftWidth:1,borderRightWidth:1,borderBottomWidth:1,borderColor:C.line,paddingHorizontal:12,paddingVertical:6,flexDirection:'row',alignItems:'center',gap:column.gap,minHeight:74}}>
  {showPhotos&&<View style={{width:column.photo}}><ProductPhoto uri={p.photoUri} name={p.name} onPreview={previewPhoto} localAccountId={localPhotoAccountId} fit="contain" size={spacious?60:44} neutral showPlaceholderLabel={false}/></View>}
  <View style={{flex:1,minWidth:0,gap:3}}><Text style={[styles.bold,{fontSize:spacious?17:14}]} numberOfLines={2}>{p.name}</Text><Text style={{fontSize:spacious?14:12,color:C.muted}}>{p.category||'Без категории'}</Text></View>
  <View style={{width:column.article}}><Text style={{fontSize:spacious?15:13,color:C.muted}} numberOfLines={1}>{p.article||'—'}</Text></View>
  <View style={{width:column.code}}><Text style={{fontSize:spacious?15:13,color:C.muted}} numberOfLines={1}>{p.code||'—'}</Text></View>
  <View style={{width:column.price}}><Text style={[styles.bold,{fontSize:spacious?17:14}]}>{format(p.price)}</Text>{admin&&<Label>Закупка: {format(p.cost)}</Label>}</View>
  {showStock&&<View style={{width:column.stock}}><Text style={{fontSize:spacious?15:13,fontWeight:'600',color:p.stock<=p.minimum?C.red:C.green}}>{p.stock} {p.unit||'шт.'}</Text></View>}
  <Pressable accessibilityRole="button" accessibilityLabel={'Добавить в корзину: '+p.name} disabled={addDisabled} onPress={handleAdd} style={({pressed})=>({width:column.action,minHeight:40,paddingHorizontal:4,borderWidth:1,borderColor:C.green,borderRadius:8,alignItems:'center',justifyContent:'center',opacity:addDisabled?.4:pressed?.65:1})}><Text style={{color:C.green,fontSize:spacious?15:13,fontWeight:'600'}}>Добавить</Text></Pressable>
 </View>;
 if(selling&&layout==='list'&&width<design.desktop.breakpoint)return <View style={[styles.card,{padding:12,borderRadius:10,flexDirection:'row',alignItems:'center',gap:12}]}>
  {showPhotos&&<ProductPhoto uri={p.photoUri} name={p.name} onPreview={previewPhoto} localAccountId={localPhotoAccountId} fit="contain" size={68} neutral showPlaceholderLabel={false}/>}
  <View style={{flex:1,minWidth:0,gap:3}}><Text style={styles.bold} numberOfLines={2}>{p.name}</Text>{!!p.article&&<Label>Артикул: {p.article}</Label>}<Text style={{fontSize:12,color:C.muted}} numberOfLines={1}>{p.category||'Без категории'} · {p.code||'Без кода'}</Text><Text style={styles.productPrice}>Оптовая: {format(p.price)}</Text>{admin&&<Label>Закупочная: {format(p.cost)}</Label>}{showStock&&<Text style={{fontSize:12,color:p.stock<=p.minimum?C.red:C.green}}>{p.stock} {p.unit||'шт.'} в наличии</Text>}</View>
  <Pressable accessibilityRole="button" accessibilityLabel={'Добавить в корзину: '+p.name} disabled={addDisabled} onPress={handleAdd} style={({pressed})=>({width:44,height:44,borderRadius:8,backgroundColor:addDisabled?C.line:C.mint,alignItems:'center',justifyContent:'center',opacity:pressed?.65:1})}><Icon name="plus" size={20} color={addDisabled?C.muted:C.green}/></Pressable>
 </View>;
 return <View style={[styles.card,{padding:layout==='list'?12:14,gap:8}]}><View style={styles.productCardTop}><View style={[styles.productHead,{flex:1,minWidth:0,flexDirection:layout==='grid'?'column':'row',alignItems:layout==='grid'?'stretch':'center'}]}>{showPhotos&&<ProductPhoto uri={p.photoUri} name={p.name} onPreview={previewPhoto} localAccountId={localPhotoAccountId} large={layout==='grid'} fit={layout==='grid'?'cover':'contain'} square={layout==='grid'} size={width<420?96:120} showPlaceholderLabel={false}/>}<View style={{flex:1,gap:3,minWidth:0,paddingRight:layout==='grid'&&!showPhotos?50:0}}><Text style={styles.bold}>{p.name}</Text>{!!p.article&&<Label>Артикул: {p.article}</Label>}<Label>{p.category} · {p.code||'Без кода'}</Label><Text style={styles.productPrice}>Оптовая: {format(p.price)}</Text>{admin&&<Label>Закупочная: {format(p.cost)}</Label>}<Label>Дилерская: {format(p.dealerPrice??0)}</Label>{showStock&&layout==='list'&&<Text style={{fontSize:12,color:p.stock<=p.minimum?C.red:C.muted}}>{p.stock} {p.unit||'шт.'} · {p.archived?'В корзине':p.stock<=p.minimum?'Мало':'В наличии'}</Text>}</View></View>
 <View style={layout==='grid'?{position:'absolute',right:4,top:4}:undefined}>{selling?(
  <Pressable accessibilityRole="button" accessibilityLabel={'Добавить в корзину: '+p.name} disabled={addDisabled} onPress={handleAdd} style={({pressed})=>[{width:44,height:44,borderRadius:8,backgroundColor:addDisabled?C.line:C.mint,alignItems:'center',justifyContent:'center',opacity:pressed?0.65:1}]}>
   <Icon name="plus" size={20} color={addDisabled?C.muted:C.green}/>
  </Pressable>
 ):actions.length>0&&<ActionMenu items={actions} accessibilityLabel={'Действия: '+p.name}/>}</View>
 </View>
 {showStock&&(layout==='grid'||p.archivedAt)&&<View style={styles.productFooter}><Text style={{fontSize:12,color:p.stock<=p.minimum?C.red:C.muted}}>{p.archived?'Корзина · ':''}{p.stock} {p.unit||'шт.'} · {p.archivedAt?'истекает '+new Date(Date.parse(p.archivedAt)+30*86400000).toLocaleDateString('ru-RU'):p.stock<=p.minimum?'мало':'в наличии'}</Text></View>}</View>;
});
