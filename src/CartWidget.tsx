import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Animated,Easing,Image,KeyboardAvoidingView,Modal,Platform,Pressable,ScrollView,StyleSheet,Text,TextInput,useWindowDimensions,View} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {cachedProductPhoto} from './photoCache';
import {type Store} from './domain';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {Button,Field,Icon,Label,Title,useTheme} from './ui';

// Share the persistent cache with catalog images and PDF export.
function useResolvedUri(uri?:string){
 const [resolved,setResolved]=useState<string|undefined>();
 const [broken,setBroken]=useState(false);
 useEffect(()=>{
  let live=true;let release:(()=>void)|undefined;setBroken(false);setResolved(undefined);
  if(uri)void cachedProductPhoto(uri).then(photo=>{
   if(live){release=photo.release;setResolved(photo.uri);}else photo.release();
  }).catch(()=>{if(live)setBroken(true);});
  return()=>{live=false;release?.();};
 },[uri]);
 return{resolved,broken};
}

// ─── Small product image in popup ─────────────────────────────────────────
function CartItemPhoto({uri,name,panel=false}:{uri?:string;name:string;panel?:boolean}){
 const {C,styles}=useTheme();
 const{resolved,broken}=useResolvedUri(uri);
 const size=panel?72:52;
 return(
  <View style={{width:size,height:size,borderRadius:panel?8:13,overflow:'hidden',backgroundColor:panel?C.bg:C.mint,alignItems:'center',justifyContent:'center',flexShrink:0}}>
   {resolved&&!broken
    ?<Image source={{uri:resolved}} style={{width:'100%',height:'100%'}} resizeMode="cover" onError={()=>{}}/>
    :<Icon name="box" size={22} color={C.green}/>}
  </View>
 );
}

// ─── Flying particle that animates from source to cart icon ───────────────
export type FlyTrigger={photoUri?:string;name:string};

interface FlyParticle{id:number;uri?:string;name:string;startX:number;startY:number}

function FlyingParticle({p,targetX,targetY,onDone}:{p:FlyParticle;targetX:number;targetY:number;onDone:()=>void}){
 const {C,styles}=useTheme();
 const x=useRef(new Animated.Value(p.startX)).current;
 const y=useRef(new Animated.Value(p.startY)).current;
 const scale=useRef(new Animated.Value(1)).current;
 const opacity=useRef(new Animated.Value(1)).current;
 const{resolved,broken}=useResolvedUri(p.uri);
 useEffect(()=>{
  Animated.parallel([
   Animated.timing(x,{toValue:targetX,duration:520,easing:Easing.out(Easing.quad),useNativeDriver:true}),
   Animated.timing(y,{toValue:targetY,duration:520,easing:Easing.in(Easing.quad),useNativeDriver:true}),
   Animated.timing(scale,{toValue:0.18,duration:520,easing:Easing.in(Easing.quad),useNativeDriver:true}),
   Animated.timing(opacity,{toValue:0,duration:420,delay:100,useNativeDriver:true}),
  ]).start(()=>onDone());
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 return(
  <Animated.View pointerEvents="none" style={{position:'absolute',left:0,top:0,transform:[{translateX:x},{translateY:y},{scale}],opacity,zIndex:9999,width:56,height:56,borderRadius:14,overflow:'hidden',backgroundColor:C.mint,alignItems:'center',justifyContent:'center',elevation:20,shadowColor:C.shadow,shadowOpacity:.25,shadowRadius:8,shadowOffset:{width:0,height:4}}}>
   {resolved&&!broken
    ?<Image source={{uri:resolved}} style={{width:'100%',height:'100%'}} resizeMode="cover"/>
    :<Icon name="box" size={26} color={C.green}/>}
  </Animated.View>
 );
}

// ─── Cart button with badge, bounce, popup and fly-animation ──────────────
type CartItem={product:Store['products'][number];qty:number;discountPercent:string;discount:number;discountError?:string;priceRaised?:boolean};

function CartQuantity({qty,name,onChange,compact=false}:{qty:number;name:string;onChange:(qty:number)=>void;compact?:boolean}){
 const {C,styles}=useTheme();
 const [draft,setDraft]=useState(String(qty));
 useEffect(()=>setDraft(String(qty)),[qty]);
 return <TextInput placeholderTextColor={C.muted} accessibilityLabel={'Количество '+name} value={draft} keyboardType="number-pad" selectTextOnFocus onChangeText={raw=>{const digits=raw.replace(/[^0-9]/g,'');setDraft(digits);const next=Number(digits);if(Number.isSafeInteger(next)&&next>0)onChange(next);}} onEndEditing={()=>setDraft(String(qty))} style={[styles.input,{width:compact?44:64,minHeight:40,paddingHorizontal:4,paddingVertical:4,textAlign:'center'},compact&&{borderRadius:4}]}/>;
}

interface CartButtonProps{
 panel?:boolean;
 returning?:boolean;
 receiving?:boolean;
 showStock?:boolean;
 headerAction?:React.ReactNode;
 cartItems:CartItem[];
 cartTotal:number;
 onCheckout:()=>void;
 onRemove:(id:string)=>void;
 onChangeQty:(id:string,qty:number)=>void;
 onChangeDiscount:(id:string,percent:string)=>void;
 /** Pass ref so parent can trigger fly animation */
 flyRef:React.RefObject<FlyHandle|null>;
}

export interface FlyHandle{
 fly:(trigger:FlyTrigger,fromX:number,fromY:number)=>void;
 /** Absolute position of the cart icon centre, measured after layout */
 getTarget:()=>Promise<{x:number;y:number}>;
}

export function CartButton({cartItems,cartTotal,onCheckout,onRemove,onChangeQty,onChangeDiscount,flyRef,panel=false,showStock=true,returning=false,receiving=false,headerAction}:CartButtonProps){
 const {format}=useCurrencyDisplay();
 const {C,styles}=useTheme();
 const {width}=useWindowDimensions();
 const [popupVisible,setPopupVisible]=useState(false);
 const [particles,setParticles]=useState<FlyParticle[]>([]);
 const [cartTarget,setCartTarget]=useState<{x:number;y:number}>({x:0,y:0});
 const bounceScale=useRef(new Animated.Value(1)).current;
 const iconRef=useRef<View>(null);
 const totalItems=cartItems.reduce((s,i)=>s+i.qty,0);

 // Measure cart icon position on layout and periodically
 const measureTarget=useCallback(()=>{
  iconRef.current?.measureInWindow((x,y,w,h)=>{
   setCartTarget({x:x+w/2-28,y:y+h/2-28});
  });
 },[]);

 // Expose fly handle to parent
 useEffect(()=>{
  if(!flyRef)return;
  (flyRef as React.MutableRefObject<FlyHandle>).current={
   fly:(trigger,fromX,fromY)=>{
    if(panel)return;
    measureTarget();
    const id=Date.now()+Math.random();
    setParticles(prev=>[...prev,{id,uri:trigger.photoUri,name:trigger.name,startX:fromX-28,startY:fromY-28}]);
    // bounce cart icon
    Animated.sequence([
     Animated.timing(bounceScale,{toValue:1.35,duration:140,useNativeDriver:true}),
     Animated.spring(bounceScale,{toValue:1,friction:4,useNativeDriver:true}),
    ]).start();
   },
   getTarget:()=>new Promise(resolve=>{
    iconRef.current?.measureInWindow((x,y,w,h)=>resolve({x:x+w/2-28,y:y+h/2-28}));
   }),
  };
 },[flyRef,bounceScale,measureTarget,panel]);

 if(panel)return <View ref={iconRef} onLayout={measureTarget} accessibilityLabel={returning?"Корзина возврата":"Корзина продажи"} style={{width:width>=1450?395:320,backgroundColor:C.white,borderWidth:1,borderColor:C.line,borderRadius:10,minHeight:0,marginTop:16,marginRight:16,marginBottom:24,overflow:'hidden'}}><View style={{paddingHorizontal:20,minHeight:82,gap:12,borderBottomWidth:1,borderBottomColor:C.line,flexDirection:'row',alignItems:'center'}}><Icon name="bag" size={25} color={C.green}/><View style={{flex:1,gap:4}}><Text accessibilityRole="header" style={{fontSize:width>=1450?23:18,fontWeight:'700',color:C.ink}}>Корзина ({cartItems.length})</Text></View>{cartItems.length>0&&<Pressable accessibilityRole="button" accessibilityLabel="Очистить корзину" onPress={()=>cartItems.forEach(item=>onRemove(item.product.id))} style={{padding:8}}><Text style={{color:C.muted,fontSize:13}}>Очистить</Text></Pressable>}{headerAction}</View><CartContents receiving={receiving} returning={returning} panel showStock={showStock} cartItems={cartItems} cartTotal={cartTotal} onRemove={onRemove} onChangeQty={onChangeQty} onChangeDiscount={onChangeDiscount} onCheckout={onCheckout}/></View>;
 const removeDone=(id:number)=>setParticles(prev=>prev.filter(p=>p.id!==id));

 return(
  <>
   {/* Floating particles — rendered outside any clipping container */}
   {particles.map(p=>(
    <FlyingParticle key={p.id} p={p} targetX={cartTarget.x} targetY={cartTarget.y} onDone={()=>removeDone(p.id)}/>
   ))}

   {/* Cart icon button */}
   <Animated.View ref={iconRef} onLayout={measureTarget} style={{transform:[{scale:bounceScale}]}}>
    <Pressable
     accessibilityRole="button"
     accessibilityLabel={`Корзина · ${totalItems} товар`}
     onPress={()=>setPopupVisible(true)}
     style={[styles.avatar,{position:'relative'}]}
    >
     <CartIcon/>
     {totalItems>0&&(
      <View style={{position:'absolute',top:5,right:5,minWidth:18,height:18,borderRadius:8,backgroundColor:C.red,alignItems:'center',justifyContent:'center',paddingHorizontal:3}}>
       <Text style={{color:C.onDanger,fontSize:11,fontWeight:'700',lineHeight:14}}>{totalItems>99?'99+':totalItems}</Text>
      </View>
     )}
    </Pressable>
   </Animated.View>

   {/* Cart popup modal */}
   <Modal visible={popupVisible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={()=>setPopupVisible(false)}>
    <SafeAreaProvider><SafeAreaView edges={['top','bottom','left','right']} style={{flex:1,backgroundColor:C.scrim}}><KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':'height'} style={{flex:1,justifyContent:'flex-end'}}>
    <Pressable accessibilityRole="button" accessibilityLabel="Закрыть корзину" style={StyleSheet.absoluteFill} onPress={()=>setPopupVisible(false)}/>
    <View style={{backgroundColor:C.bg,borderTopLeftRadius:28,borderTopRightRadius:28,paddingBottom:12,maxHeight:'85%',flexShrink:1}}>
     {/* Handle */}
     <View style={{alignItems:'center',paddingTop:12,paddingBottom:4}}>
      <View style={{width:40,height:4,borderRadius:2,backgroundColor:C.line}}/>
     </View>
     <View style={{paddingHorizontal:20,paddingBottom:12,flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
      <View style={{flex:1,minWidth:0}}><Title>{returning?"Корзина возврата":"Корзина · "+format(cartTotal)}</Title></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Закрыть корзину" onPress={()=>setPopupVisible(false)} style={{padding:12}}>
       <Icon name="close" size={20} color={C.muted}/>
      </Pressable>
     </View>

     <CartContents receiving={receiving} returning={returning} showStock={showStock} cartItems={cartItems} cartTotal={cartTotal} onRemove={onRemove} onChangeQty={onChangeQty} onChangeDiscount={onChangeDiscount} onCheckout={()=>{setPopupVisible(false);onCheckout();}}/>
    </View>
    </KeyboardAvoidingView></SafeAreaView></SafeAreaProvider>
   </Modal>
  </>
 );
}

function CartPanelItem({item,onRemove,onChangeQty,onChangeDiscount,showStock,returning,receiving}:{receiving:boolean;returning:boolean;item:CartItem;onRemove:(id:string)=>void;onChangeQty:(id:string,qty:number)=>void;onChangeDiscount:(id:string,percent:string)=>void;showStock:boolean}){
 const {format}=useCurrencyDisplay();
 const {C,styles}=useTheme();const [discountOpen,setDiscountOpen]=useState(false);
 const {product:p,qty,discountPercent,discount,discountError,priceRaised}=item;
 const canAdd=returning||receiving?qty<1_000_000:qty<p.stock;
 return <View style={{paddingVertical:16,borderBottomWidth:1,borderBottomColor:C.line,flexDirection:'row',gap:12}}>
  <CartItemPhoto uri={p.photoUri} name={p.name} panel/>
  <View style={{flex:1,minWidth:0,gap:5}}>
   <View style={{flexDirection:'row',alignItems:'flex-start',gap:4}}><Text style={[styles.bold,{flex:1}]} numberOfLines={2}>{p.name}</Text><Pressable accessibilityRole="button" accessibilityLabel={'Убрать '+p.name+' из корзины'} onPress={()=>onRemove(p.id)} style={{padding:4}}><Icon name="close" size={18} color={C.muted}/></Pressable></View>
   {!returning&&<Label>{format(p.price)} за {p.unit||'шт.'}</Label>}
   <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6,flexWrap:'wrap'}}><View style={{flexDirection:'row',alignItems:'center',gap:2}}>
    <Pressable accessibilityRole="button" accessibilityLabel={'Уменьшить количество '+p.name} onPress={()=>{if(qty>1)onChangeQty(p.id,qty-1);else onRemove(p.id);}} style={{width:36,height:40,borderWidth:1,borderColor:C.line,borderRadius:5,alignItems:'center',justifyContent:'center'}}><Icon name="minus" size={15} color={C.ink}/></Pressable>
    <CartQuantity compact qty={qty} name={p.name} onChange={next=>onChangeQty(p.id,next)}/>
    <Pressable accessibilityRole="button" accessibilityLabel={'Увеличить количество '+p.name} disabled={!canAdd} onPress={()=>{if(canAdd)onChangeQty(p.id,qty+1);}} style={{width:36,height:40,borderWidth:1,borderColor:C.line,borderRadius:5,alignItems:'center',justifyContent:'center',opacity:!canAdd?.4:1}}><Icon name="plus" size={15} color={C.ink}/></Pressable>
   </View>{!returning&&<Text style={[styles.bold,{fontSize:15}]}>{format(p.price*Math.max(0,qty)-discount)}</Text>}</View>
   {showStock&&<Text style={{color:C.muted,fontSize:12}}>На складе: {p.stock} {p.unit||'шт.'}</Text>}
   {!returning&&!receiving&&!priceRaised&&<><Pressable accessibilityRole="button" accessibilityLabel={'Изменить скидку '+p.name} onPress={()=>setDiscountOpen(!discountOpen)}><Text style={{color:C.green,fontSize:12}}>{discountOpen?'Скрыть скидку':discount>0?'Изменить скидку':'Добавить скидку'}</Text></Pressable>
   {(discountOpen||!!discountError)&&<Field label={'Скидка, % · '+p.name} value={discountPercent} onChange={raw=>onChangeDiscount(p.id,raw)} numeric/>}{discount>0&&<Label>Скидка: {format(discount)}</Label>}{!!discountError&&<Text style={styles.error}>{discountError}</Text>}</>}{!returning&&!receiving&&<>{qty>p.stock&&<Text style={styles.error}>{showStock?`На складе только ${p.stock} ${p.unit||'шт.'}. Уменьшите количество.`:'Недостаточно товара. Уменьшите количество.'}</Text>}{p.archived&&<Text style={styles.error}>Товар удалён из каталога. Уберите его из корзины.</Text>}</>}
  </View>
 </View>;
}

function CartContents({cartItems,cartTotal,onCheckout,onRemove,onChangeQty,onChangeDiscount,panel=false,showStock=true,returning=false,receiving=false}:Pick<CartButtonProps,'cartItems'|'cartTotal'|'onCheckout'|'onRemove'|'onChangeQty'|'onChangeDiscount'|'showStock'|'returning'|'receiving'>&{panel?:boolean}){
 const {format}=useCurrencyDisplay();
 const {C,styles}=useTheme();
 const [discountOpen,setDiscountOpen]=useState<Record<string,boolean>>({});
 const scrollRef=useRef<ScrollView>(null),first=cartItems[0],frontKey=first?first.product.id+':'+first.qty:'';
 useEffect(()=>{if(!frontKey)return;const frame=requestAnimationFrame(()=>scrollRef.current?.scrollTo({y:0,animated:true}));return()=>cancelAnimationFrame(frame);},[frontKey]);
 const canCheckout=cartItems.length>0&&cartItems.every(({product,qty,discountError})=>Number.isSafeInteger(qty)&&qty>0&&(returning||receiving?qty<=1_000_000:cartTotal>0&&!discountError&&!product.archived&&qty<=product.stock));
 return <>     <ScrollView ref={scrollRef} style={panel?{flex:1,minHeight:0}:{flexShrink:1}} contentContainerStyle={{paddingHorizontal:16,gap:4,paddingBottom:8}} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      {cartItems.length===0&&<View style={{paddingVertical:32,gap:8,alignItems:'center'}}><Icon name="bag" size={32}/><Title>Корзина пуста</Title><Text style={[styles.muted,{textAlign:'center'}]}>{returning?'Добавьте товары, которые возвращает клиент.':'Добавьте товары из каталога.\nКоличество и сумма появятся здесь.'}</Text></View>}
      {cartItems.map(({product:p,qty,discountPercent,discount,discountError,priceRaised})=>{const canAdd=returning||receiving?qty<1_000_000:qty<p.stock;return panel?<CartPanelItem key={p.id} item={{product:p,qty,discountPercent,discount,discountError,priceRaised}} showStock={showStock} returning={returning} receiving={receiving} onRemove={onRemove} onChangeQty={onChangeQty} onChangeDiscount={onChangeDiscount}/>:(
       <View key={p.id} style={{gap:8,paddingVertical:10,borderBottomWidth:1,borderBottomColor:C.line}}><View style={{flexDirection:'row',alignItems:'center',gap:12}}>
        <CartItemPhoto uri={p.photoUri} name={p.name} panel={panel}/>
        <View style={{flex:1,minWidth:0,gap:3}}>
         <Text style={styles.bold} numberOfLines={2}>{p.name}</Text>
         {!returning&&<Label>{format(p.price)} за {p.unit||'шт.'}</Label>}
         {!returning&&<Text style={{color:C.green,fontWeight:'700',fontSize:13}}>{format(p.price*Math.max(0,qty)-discount)}</Text>}
         {showStock&&<Label>На складе: {p.stock} {p.unit||'шт.'}</Label>}
        </View>
        </View><View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'}}>
         <View style={{flexDirection:'row',alignItems:'center',gap:6}}>
          <Pressable accessibilityRole="button" accessibilityLabel={'Уменьшить количество '+p.name} onPress={()=>{if(qty>1)onChangeQty(p.id,qty-1);else onRemove(p.id);}} style={{width:44,height:44,borderRadius:9,backgroundColor:C.mint,alignItems:'center',justifyContent:'center'}}>
           <Icon name="minus" size={16} color={C.green}/>
          </Pressable>
          <CartQuantity qty={qty} name={p.name} onChange={next=>onChangeQty(p.id,next)}/>
          <Pressable accessibilityRole="button" accessibilityLabel={'Увеличить количество '+p.name} onPress={()=>{if(canAdd)onChangeQty(p.id,qty+1);}} disabled={!canAdd} style={{width:44,height:44,borderRadius:9,backgroundColor:!canAdd?C.line:C.mint,alignItems:'center',justifyContent:'center'}}>
           <Icon name="plus" size={16} color={!canAdd?C.muted:C.green}/>
          </Pressable>
         </View>
         <Pressable accessibilityRole="button" accessibilityLabel={'Убрать '+p.name+' из корзины'} onPress={()=>onRemove(p.id)} style={{minHeight:44,justifyContent:'center',paddingHorizontal:12}}>
          <Label>Убрать</Label>
         </Pressable>
        </View>
        {!returning&&!receiving&&!priceRaised&&<><Pressable accessibilityRole="button" accessibilityLabel={'Изменить скидку '+p.name} onPress={()=>setDiscountOpen(current=>({...current,[p.id]:!current[p.id]}))}><Text style={{color:C.green,fontSize:12}}>{discountOpen[p.id]?'Скрыть скидку':discount>0?'Изменить скидку':'Добавить скидку'}</Text></Pressable>{(discountOpen[p.id]||!!discountError)&&<Field label={"Скидка, % · "+p.name} value={discountPercent} onChange={raw=>onChangeDiscount(p.id,raw)} numeric/>}{discount>0&&<Label>Скидка: {format(discount)}</Label>}{!!discountError&&<Text style={styles.error}>{discountError}</Text>}</>}{!returning&&!receiving&&<>{qty>p.stock&&<Text style={styles.error}>{showStock?`На складе только ${p.stock} ${p.unit||'шт.'}. Уменьшите количество.`:'Недостаточно товара. Уменьшите количество.'}</Text>}
        {p.archived&&<Text style={styles.error}>Товар удалён из каталога. Уберите его из корзины.</Text>}</>}
       </View>
      );})}
     </ScrollView>

     {cartItems.length>0&&(
      <View style={{paddingHorizontal:16,paddingTop:12,paddingBottom:panel?20:0,gap:8,flexShrink:0,borderTopWidth:1,borderTopColor:C.line}}>
       {returning?<Label>Сумма рассчитается по исходной продаже.</Label>:<View style={{flexDirection:'row',justifyContent:'space-between',gap:8,flexWrap:'wrap'}}><Label>{panel?'Итого':'К оплате'}</Label><Text style={[styles.metricValue,{fontSize:24}]}>{format(cartTotal)}</Text></View>}{!canCheckout&&<Label>{returning?"Проверьте количество товаров.":"Проверьте количество и остаток товаров."}</Label>}
       <Button disabled={!canCheckout} title={returning?"Оформить возврат":receiving?"Оформить приёмку":"Оформить продажу"} onPress={()=>{if(canCheckout)onCheckout();}}/>
      </View>
     )}
</>;
}

// ─── Cart SVG icon ─────────────────────────────────────────────────────────
import Svg,{Path} from 'react-native-svg';
function CartIcon(){
 const {C,styles}=useTheme();
 return(
  <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={C.ink} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
   <Path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/>
   <Path d="M3 6h18"/>
   <Path d="M16 10a4 4 0 0 1-8 0"/>
  </Svg>
 );
}
