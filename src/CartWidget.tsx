import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Animated,Easing,PanResponder,KeyboardAvoidingView,Modal,Platform,Pressable,ScrollView,StyleSheet,useWindowDimensions,View} from 'react-native';
import {Text,TextInput} from './InterfaceTypography';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {format as formatSom,transferPriceLabel,type Store,type TransferPriceTier} from './domain';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {Button,Icon,Label,Title,useTheme} from './ui';

// ─── Flying particle that animates from source to cart icon ───────────────
export type FlyTrigger={photoUri?:string;name:string};

interface FlyParticle{id:number;uri?:string;name:string;startX:number;startY:number}

function FlyingParticle({p,targetX,targetY,onDone}:{p:FlyParticle;targetX:number;targetY:number;onDone:()=>void}){
 const {C,styles}=useTheme();
 const x=useRef(new Animated.Value(p.startX)).current;
 const y=useRef(new Animated.Value(p.startY)).current;
 const scale=useRef(new Animated.Value(1)).current;
 const opacity=useRef(new Animated.Value(1)).current;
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
   <Icon name="box" size={26} color={C.green}/>
  </Animated.View>
 );
}

// ─── Cart button with badge, bounce, popup and fly-animation ──────────────
type CartItem={transferPricing?:{tier:'cost'}|{tier:Exclude<TransferPriceTier,'cost'>;price:string;edit:(value:string)=>void};product:Store['products'][number];qty:number;discountPercent:string;discount:number;discountError?:string;priceError?:string;priceInput?:string;priceRaised?:boolean};

function CartQuantity({qty,name,onChange,compact=false}:{qty:number;name:string;onChange:(qty:number)=>void;compact?:boolean}){
 const {C,styles}=useTheme();
 const [draft,setDraft]=useState(String(qty));
 const scale=useRef(new Animated.Value(1)).current,previous=useRef(qty);
 useEffect(()=>{setDraft(String(qty));if(previous.current!==qty){previous.current=qty;scale.stopAnimation();scale.setValue(1.18);Animated.spring(scale,{toValue:1,friction:6,useNativeDriver:true}).start();}},[qty,scale]);
 return <Animated.View style={{transform:[{scale}]}}><TextInput placeholderTextColor={C.muted} accessibilityLabel={'Количество '+name} value={draft} keyboardType="number-pad" selectTextOnFocus onChangeText={raw=>{const digits=raw.replace(/[^0-9]/g,'');setDraft(digits);const next=Number(digits);if(Number.isSafeInteger(next)&&next>0)onChange(next);}} onEndEditing={()=>setDraft(String(qty))} style={[styles.input,{width:compact?38:64,minHeight:38,height:38,paddingHorizontal:3,paddingVertical:3,textAlign:'center'},compact&&{borderRadius:0,borderTopWidth:0,borderBottomWidth:0,fontSize:14}]}/></Animated.View>;
}

interface CartButtonProps{
 panel?:boolean;
 returning?:boolean;
 receiving?:boolean;
 transferring?:boolean;
 showStock?:boolean;
 headerAction?:React.ReactNode;
 priceSelector?:React.ReactNode;
 cartItems:CartItem[];
 cartTotal:number;
 onCheckout:()=>void;
 onRemove:(id:string)=>void;
 onChangeQty:(id:string,qty:number)=>void;
 onChangePrice:(id:string,price:string)=>void;
 /** Pass ref so parent can trigger fly animation */
 flyRef:React.RefObject<FlyHandle|null>;
}

export interface FlyHandle{
 fly:(trigger:FlyTrigger,fromX:number,fromY:number)=>void;
 /** Absolute position of the cart icon centre, measured after layout */
 getTarget:()=>Promise<{x:number;y:number}>;
}

export function CartButton({cartItems,cartTotal,onCheckout,onRemove,onChangeQty,onChangePrice,flyRef,panel=false,showStock=true,returning=false,receiving=false,transferring=false,headerAction,priceSelector}:CartButtonProps){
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

 if(panel)return <View ref={iconRef} onLayout={measureTarget} accessibilityLabel={returning?"Корзина возврата":"Корзина продажи"} style={{width:width>=1450?395:320,backgroundColor:C.white,borderWidth:1,borderColor:C.line,borderRadius:0,minHeight:0,overflow:'hidden'}}><View style={{paddingHorizontal:20,minHeight:64,gap:10,borderBottomWidth:1,borderBottomColor:C.line,flexDirection:'row',alignItems:'center'}}><Icon name="bag" size={21} color={C.green}/><View style={{flex:1,gap:4}}><Text accessibilityRole="header" style={{fontSize:width>=1450?20:18,fontWeight:'700',color:C.ink}}>Корзина ({cartItems.length})</Text></View>{cartItems.length>0&&<Pressable accessibilityRole="button" accessibilityLabel="Очистить корзину" onPress={()=>cartItems.forEach(item=>onRemove(item.product.id))} style={{padding:8}}><Text style={{color:C.muted,fontSize:13}}>Очистить</Text></Pressable>}{headerAction}</View><CartContents priceSelector={priceSelector} transferring={transferring} receiving={receiving} returning={returning} panel showStock={showStock} cartItems={cartItems} cartTotal={cartTotal} onRemove={onRemove} onChangeQty={onChangeQty} onChangePrice={onChangePrice} onCheckout={onCheckout}/></View>;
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
      <View style={{flex:1,minWidth:0}}><Title>{transferring?"Корзина передачи":returning?"Корзина возврата":"Корзина · "+format(cartTotal)}</Title></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Закрыть корзину" onPress={()=>setPopupVisible(false)} style={{padding:12}}>
       <Icon name="close" size={20} color={C.muted}/>
      </Pressable>
     </View>

     <CartContents priceSelector={priceSelector} transferring={transferring} receiving={receiving} returning={returning} showStock={showStock} cartItems={cartItems} cartTotal={cartTotal} onRemove={onRemove} onChangeQty={onChangeQty} onChangePrice={onChangePrice} onCheckout={()=>{setPopupVisible(false);onCheckout();}}/>
    </View>
    </KeyboardAvoidingView></SafeAreaView></SafeAreaProvider>
   </Modal>
  </>
 );
}

function CartLine({item,onRemove,onChangeQty,onChangePrice,showStock,returning,receiving,transferring}:{item:CartItem;onRemove:(id:string)=>void;onChangeQty:(id:string,qty:number)=>void;onChangePrice:(id:string,price:string)=>void;showStock:boolean;returning:boolean;receiving:boolean;transferring:boolean}){
 const {C,styles}=useTheme();
 const {product:p,qty,discountError,priceError,priceInput,transferPricing}=item;
 const canAdd=returning||receiving?qty<1_000_000:qty<p.stock;
 const offset=useRef(new Animated.Value(0)).current;
 const pan=useRef(PanResponder.create({onMoveShouldSetPanResponder:(_,g)=>Math.abs(g.dx)>18&&Math.abs(g.dx)>Math.abs(g.dy)*1.5,onPanResponderMove:(_,g)=>offset.setValue(Math.min(0,Math.max(-80,g.dx))),onPanResponderRelease:(_,g)=>{if(g.dx < -65){onRemove(p.id);}else Animated.spring(offset,{toValue:0,useNativeDriver:true}).start();},onPanResponderTerminate:()=>Animated.spring(offset,{toValue:0,useNativeDriver:true}).start()})).current;
 return <View style={{marginBottom:8,borderWidth:1,borderColor:C.line,borderRadius:12,overflow:'hidden',backgroundColor:C.white}}>
  <View style={{position:'absolute',right:1,top:1,bottom:1,width:79,borderTopRightRadius:11,borderBottomRightRadius:11,backgroundColor:C.red,alignItems:'center',justifyContent:'center'}}><Text style={{color:C.onDanger,fontWeight:'700',fontSize:12}}>Удалить</Text></View>
  <Animated.View {...pan.panHandlers} style={{backgroundColor:C.white,borderRadius:11,transform:[{translateX:offset}],paddingHorizontal:10,paddingVertical:9,gap:6}}>
   <View style={{flexDirection:'row',alignItems:'flex-start',gap:4}}>
    <View style={{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:6}}><Text style={[styles.bold,{fontSize:14,lineHeight:19,flexShrink:1}]} numberOfLines={1}>{p.name}</Text>{showStock&&<Text style={{color:C.muted,fontSize:11,flexShrink:0}}>На складе: {p.stock} {p.unit||'шт.'}</Text>}</View>
    <Pressable accessibilityRole="button" accessibilityLabel={'Убрать '+p.name+' из корзины'} onPress={()=>onRemove(p.id)} hitSlop={6} style={{width:36,height:36,alignItems:'center',justifyContent:'center',borderRadius:9}}><Icon name="close" size={16} color={C.muted}/></Pressable>
   </View>
   {transferPricing&&<View style={{flexDirection:'row',alignItems:'center',gap:10}}>
    <View style={{flex:1,minWidth:0,gap:4}}>
     <Text style={styles.muted}>Закупочная за ед.</Text>
     <Text style={styles.bold}>{formatSom(p.cost)}</Text>
    </View>
    {transferPricing.tier!=='cost'&&<View style={{flex:1,minWidth:0,gap:4}}>
     <Text style={styles.muted}>{transferPriceLabel(transferPricing.tier)} за ед., сом</Text>
     <TextInput key={transferPricing.tier} style={[styles.input,{fontSize:16,paddingHorizontal:8}]} keyboardType="decimal-pad" selectTextOnFocus
      accessibilityLabel={transferPriceLabel(transferPricing.tier)+' цена передачи, сом · '+p.name}
      value={transferPricing.price} onChangeText={transferPricing.edit}/>
    </View>}
   </View>}
   <View style={{flexDirection:'row',alignItems:'flex-end',justifyContent:'space-between',gap:6}}>
    {!returning&&!receiving&&!transferring?<View style={{flex:1,minWidth:0,gap:3}}><Text style={{color:C.muted,fontSize:11}}>Цена за {p.unit||'шт.'}, сом</Text><TextInput accessibilityLabel={'Цена продажи, сом · '+p.name} keyboardType="decimal-pad" selectTextOnFocus value={priceInput??String(p.price/100)} onChangeText={raw=>onChangePrice(p.id,raw)} style={[styles.input,{width:92,maxWidth:'100%',minHeight:38,height:38,borderRadius:8,paddingVertical:3,paddingHorizontal:8,fontSize:14,fontWeight:'600'}]}/></View>:<View style={{flex:1,minWidth:0}}>{receiving&&<Text style={[styles.bold,{fontSize:14}]}>{(p.price/100).toLocaleString('ru-RU')} сом / {p.unit||'шт.'}</Text>}</View>}
    <View style={{alignItems:'flex-end',gap:3}}><View style={{flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:C.line,borderRadius:8,overflow:'hidden'}}><Pressable accessibilityRole="button" accessibilityLabel={'Уменьшить количество '+p.name} onPress={()=>qty>1?onChangeQty(p.id,qty-1):onRemove(p.id)} style={{width:32,height:38,alignItems:'center',justifyContent:'center'}}><Icon name="minus" size={14} color={C.ink}/></Pressable><CartQuantity compact qty={qty} name={p.name} onChange={next=>onChangeQty(p.id,next)}/><Pressable accessibilityRole="button" accessibilityLabel={'Увеличить количество '+p.name} disabled={!canAdd} onPress={()=>onChangeQty(p.id,qty+1)} style={{width:32,height:38,alignItems:'center',justifyContent:'center',opacity:canAdd?1:.4}}><Icon name="plus" size={14} color={C.ink}/></Pressable></View></View>
   </View>
   {!!priceError&&<Text style={styles.error}>{priceError}</Text>}{!!discountError&&<Text style={styles.error}>{discountError}</Text>}{!returning&&!receiving&&qty>p.stock&&<Text style={styles.error}>Недостаточно товара. Уменьшите количество.</Text>}{!returning&&!receiving&&p.archived&&<Text style={styles.error}>Товар удалён из каталога. Уберите его из корзины.</Text>}
  </Animated.View>
 </View>;
}
function AnimatedCartTotal({total}:{total:number}){
 const {format}=useCurrencyDisplay();const {styles}=useTheme();
 const animation=useRef(new Animated.Value(0)).current;
 const [display,setDisplay]=useState(0);
 useEffect(()=>{const listener=animation.addListener(({value})=>setDisplay(Math.round(value)));return()=>animation.removeListener(listener);},[animation]);
 useEffect(()=>{const running=Animated.timing(animation,{toValue:total,duration:350,easing:Easing.out(Easing.cubic),useNativeDriver:false});running.start(({finished})=>{if(finished)setDisplay(total);});return()=>running.stop();},[animation,total]);
 return <Text accessibilityLabel={'Итого '+format(total)} style={[styles.metricValue,{fontSize:22}]}>{format(display)}</Text>;
}
function CartContents({cartItems,cartTotal,onCheckout,onRemove,onChangeQty,onChangePrice,panel=false,showStock=true,returning=false,receiving=false,transferring=false,priceSelector}:Pick<CartButtonProps,'cartItems'|'cartTotal'|'onCheckout'|'onRemove'|'onChangeQty'|'onChangePrice'|'showStock'|'returning'|'receiving'|'transferring'|'priceSelector'>&{panel?:boolean}){
 const {C,styles}=useTheme();
 const scrollRef=useRef<ScrollView>(null),first=cartItems[0],frontKey=first?first.product.id:'';
 useEffect(()=>{if(!frontKey)return;const frame=requestAnimationFrame(()=>scrollRef.current?.scrollTo({y:0,animated:true}));return()=>cancelAnimationFrame(frame);},[frontKey]);
 const canCheckout=cartItems.length>0&&cartItems.every(({product,qty,discountError,priceError})=>Number.isSafeInteger(qty)&&qty>0&&(!transferring||qty<=1_000_000)&&(returning||receiving?qty<=1_000_000:(transferring||cartTotal>0)&&!discountError&&!priceError&&!product.archived&&qty<=product.stock));
 return <>{cartItems.length>0&&priceSelector&&<View style={{paddingHorizontal:12,paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line}}>{priceSelector}</View>}
 <ScrollView ref={scrollRef} style={panel?{flex:1,minHeight:0}:{flexShrink:1}} contentContainerStyle={{paddingHorizontal:12,paddingTop:10,paddingBottom:4}} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
 {cartItems.length===0&&<View style={{paddingVertical:32,gap:8,alignItems:'center'}}><Icon name="bag" size={32}/><Title>Корзина пуста</Title><Text style={[styles.muted,{textAlign:'center'}]}>Добавьте товары из каталога.</Text></View>}
 {cartItems.map(item=><CartLine key={item.product.id} item={item} onRemove={onRemove} onChangeQty={onChangeQty} onChangePrice={onChangePrice} showStock={showStock} returning={returning} receiving={receiving} transferring={transferring}/>)}
 </ScrollView>{cartItems.length>0&&<View style={{paddingHorizontal:16,paddingTop:12,paddingBottom:panel?20:0,gap:8,borderTopWidth:1,borderTopColor:C.line}}>{transferring?<View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}><Label>Всего единиц: {cartItems.reduce((sum,item)=>sum+item.qty,0)}</Label><AnimatedCartTotal total={cartTotal}/></View>:returning?<Label>Сумма рассчитается по исходной продаже.</Label>:<View style={{flexDirection:'row',justifyContent:'space-between'}}><Label>Итого</Label><AnimatedCartTotal total={cartTotal}/></View>}{!canCheckout&&<Label>Проверьте цену, количество и остаток товаров.</Label>}<Button disabled={!canCheckout} title={transferring?'Оформить передачу':returning?'Оформить возврат':receiving?'Оформить приёмку':'Оформить продажу'} onPress={onCheckout}/></View>}</>;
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
