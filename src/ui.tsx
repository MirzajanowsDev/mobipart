import React,{createContext,useContext,useEffect,useMemo,useRef,useState} from 'react';
import {Dimensions,Modal,Platform,Pressable,ScrollView,StyleSheet,useColorScheme,useWindowDimensions,View} from 'react-native';
import {Text,TextInput} from './InterfaceTypography';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {StatusBar} from 'expo-status-bar';
import Svg,{Circle,Path,Rect} from 'react-native-svg';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {design,iosThemes,palette} from './designTokens';
const light=palette.light,dark=palette.dark;
export type ThemeMode='system'|'light'|'dark';
type ThemeStyle='telegram'|'instagram'|'whatsapp'|keyof typeof iosThemes;
const iosOptions=[['ios-glass','iOS 26 · Стекло','Глянец, прозрачные панели и блики'],['ios-matte','iOS 26 · Матовый','Спокойные поверхности и мягкие тени']] as const;
const classicOptions=[['telegram','Telegram'],['instagram','Instagram'],['whatsapp','WhatsApp']] as const;
const isIosTheme=(style:ThemeStyle)=>style==='ios-glass'||style==='ios-matte';
const accents={telegram:{light:{green:'#1684C4',accent:'#1684C4',accentHover:'#116B9F',mint:'#E4F3FC'},dark:{green:'#6AB7EA',accent:'#2788C4',accentHover:'#1971A9',mint:'#263D50',bg:'#17212B',white:'#212F3D',input:'#101B25',line:'#34495A'}},instagram:{light:{green:'#B52E7E',accent:'#B52E7E',accentHover:'#922168',mint:'#FBEAF4'},dark:{green:'#EF86C2',accent:'#B83788',accentHover:'#9B2A70',mint:'#402B39',bg:'#101010',white:'#1D1D1D',input:'#121212',line:'#363036'}},whatsapp:{light:{green:'#147A49',accent:'#147A49',accentHover:'#10653D',mint:'#E6F4EC'},dark:{green:'#62D9AD',accent:'#008069',accentHover:'#006E5A',mint:'#203D37',bg:'#0B141A',white:'#202C33',input:'#111B21',line:'#35474D'}}} as const;
export function Button({title,onPress,secondary=false,disabled=false,icon}:{title:string;onPress:()=>void;secondary?:boolean;disabled?:boolean;icon?:string}){
 const {C,styles}=useTheme();const webProps=Platform.OS==='web'?{dataSet:{tone:secondary?'secondary':'primary'}}:{};return <Pressable {...webProps} accessibilityRole="button" disabled={disabled} onPress={onPress} style={({pressed})=>[styles.button,secondary&&styles.secondary,{opacity:disabled?.45:pressed?.7:1}]}>{icon&&<Icon name={icon} size={18} color={secondary?C.green:C.onPrimary}/>}<Text style={[styles.buttonText,secondary&&{color:C.green}]}>{title}</Text></Pressable>;}
export function Card({children}:{children:React.ReactNode}){
 const {C,styles}=useTheme();return <View style={styles.card}>{children}</View>;}
export function Label({children}:{children:React.ReactNode}){
 const {C,styles}=useTheme();return <Text style={styles.muted}>{children}</Text>;}
export function Title({children}:{children:React.ReactNode}){
 const {C,styles}=useTheme();return <Text accessibilityRole="header" style={styles.h2}>{children}</Text>;}
export function Field({label,value,onChange,numeric=false,secure=false,maxLength}:{label:string;value:string;onChange:(v:string)=>void;numeric?:boolean;secure?:boolean;maxLength?:number}){
 const {C,styles}=useTheme();return <View style={{gap:7}}><Label>{label}</Label><TextInput accessibilityLabel={label} placeholderTextColor={C.muted} value={value} onChangeText={onChange} style={styles.input} keyboardType={numeric?'decimal-pad':'default'} autoCapitalize="none" secureTextEntry={secure} maxLength={maxLength}/></View>;}
export function Row({title,sub,value,onPress}:{title:string;sub?:string;value?:string;onPress?:()=>void}){
 const {C,styles}=useTheme();const {width}=useWindowDimensions();return <Pressable disabled={!onPress} accessibilityRole={onPress?'button':undefined} onPress={onPress} style={[styles.row,width<420&&{flexDirection:'column',alignItems:'stretch',gap:5}]}><View style={{flex:1,gap:5,minWidth:0}}><Text style={styles.bold}>{title}</Text>{sub&&<Label>{sub}</Label>}</View>{value&&<Text style={[styles.bold,{color:C.green,flexShrink:1,maxWidth:width<420?'100%':'48%',textAlign:width<420?'left':'right'}]}>{value}</Text>}</Pressable>;}
export type MenuAction={icon:string;label:string;onPress:()=>void;disabled?:boolean;destructive?:boolean;subItems?:MenuAction[]};
export function ActionMenu({items,title,accessibilityLabel='Действия',compact=false,ellipsis=false,onOpen}:{items:MenuAction[];title?:string;accessibilityLabel?:string;compact?:boolean;ellipsis?:boolean;onOpen?:()=>void}){
 const {C,styles}=useTheme();
 const anchor=useRef<View>(null),[placement,setPlacement]=useState<{top:number;left:number}|null>(null),[visible,setVisible]=useState(false);
 const [expanded,setExpanded]=useState<string>();
 const maxHeight=Dimensions.get('window').height-24;
 const sideWidth=176;
 const showSide=!!placement&&placement.left>=sideWidth+20;
 const subItems=items.find(item=>item.label===expanded)?.subItems;
 function openMenu(){anchor.current?.measureInWindow((x,y,w,h)=>{const {width,height}=Dimensions.get('window'),menuHeight=Math.min(items.length*48+12,height-24),menuWidth=216;let top=y+h+6;if(top+menuHeight>height-12)top=Math.max(12,y-menuHeight-6);const left=Math.min(Math.max(12,x+w-menuWidth),width-menuWidth-12);setPlacement({top,left});setVisible(true);onOpen?.();});}
 function closeMenu(){setExpanded(undefined);setVisible(false);}
 function action(item:MenuAction){
  const nested=!!item.subItems?.length;
  return <Pressable key={item.label} accessibilityRole="button" accessibilityState={nested?{expanded:expanded===item.label}:undefined} disabled={item.disabled} onPress={()=>{
   if(nested)setExpanded(expanded===item.label?undefined:item.label);else closeMenu();
   item.onPress();
  }} style={({pressed})=>[styles.actionMenuItem,{opacity:item.disabled?.42:pressed?.68:1}]}><Icon name={item.icon} size={19} color={item.destructive?C.red:C.green}/><Text style={[styles.actionMenuText,{flex:1},item.destructive&&{color:C.red}]}>{item.label}</Text>{nested&&<Text style={{color:C.muted}}>{expanded===item.label?'−':showSide?'‹':'+'}</Text>}</Pressable>;
 }
 return <><View ref={anchor} collapsable={false}><Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityHint="Открыть меню действий" accessibilityState={{expanded:visible}} onPress={openMenu} style={({pressed})=>[styles.actionMenuTrigger,compact&&{width:36,backgroundColor:'transparent'},title&&{width:'auto',paddingHorizontal:12,flexDirection:'row',gap:8},{opacity:pressed?.65:1}]}><Icon name={title&&!ellipsis?"arrows":"moreVertical"} size={compact?18:22} color={title?C.green:C.ink}/>{title&&<Text style={[styles.buttonText,{color:C.green}]}>{title}</Text>}</Pressable></View>
 <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={closeMenu}><View style={styles.actionMenuOverlay}><Pressable accessibilityLabel="Закрыть меню" onPress={closeMenu} style={StyleSheet.absoluteFill}/>
  {placement&&<><View style={[styles.actionMenu,placement,{maxHeight:Math.min(maxHeight,Dimensions.get('window').height-placement.top-12)}]}><ScrollView keyboardShouldPersistTaps="handled">{items.map((item,index)=><React.Fragment key={item.label+'-'+index}>{action(item)}{!showSide&&expanded===item.label&&<View style={{paddingLeft:12}}>{subItems?.map(action)}</View>}</React.Fragment>)}</ScrollView></View>
   {showSide&&subItems&&<View style={[styles.actionMenu,{left:placement.left-sideWidth-8,top:placement.top,width:sideWidth,maxHeight:Dimensions.get('window').height-placement.top-12}]}><ScrollView keyboardShouldPersistTaps="handled">{subItems.map(action)}</ScrollView></View>}
  </>}</View></Modal></>;
}
export function Donut({data}:{data:{name:string;value:number}[]}){
 const {format}=useCurrencyDisplay();
 const {C,styles}=useTheme();
 const sum=data.reduce((a,d)=>a+d.value,0);
 if(!sum)return <Label>Пока нет расходов для диаграммы.</Label>;
 return <View style={{gap:16}}>{[...data].sort((a,b)=>b.value-a.value).map((d,index)=><View key={d.name} style={{gap:7}}><View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:8}}><Text style={[styles.bold,{flexGrow:1,flexBasis:120}]}>{d.name}</Text><Text style={[styles.bold,{fontVariant:['tabular-nums']}]}>{format(d.value)} · {Math.round(d.value/sum*100)}%</Text></View><View accessibilityLabel={`${d.name}: ${Math.round(d.value/sum*100)} процентов`} style={{height:5,borderRadius:3,backgroundColor:C.mint,overflow:'hidden'}}><View style={{height:5,width:`${d.value/sum*100}%`,backgroundColor:[C.accent,C.chartTeal,C.coral,C.peach][index%4],borderRadius:3}}/></View></View>)}</View>;
}
const makeStyles=(C:typeof light,ios=false)=> {
 const font=ios&&Platform.OS==='web'?"-apple-system, BlinkMacSystemFont, system-ui, sans-serif":design.font;
 return StyleSheet.create({
 root:{flex:1,backgroundColor:C.bg},content:{padding:18,gap:14,paddingBottom:28},
 header:{paddingHorizontal:22,paddingTop:18,paddingBottom:12,flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:12},headerActions:{flexDirection:'row',alignItems:'center',gap:8,flexShrink:0},
 brand:{fontSize:11,letterSpacing:1.8,color:C.muted,fontWeight:'600'},h1:{fontFamily:font,fontSize:28,fontWeight:'700',color:C.ink,marginTop:5,flexShrink:1,letterSpacing:-.6},h2:{flexShrink:1,fontSize:18,fontWeight:'600',color:C.ink},heroTitle:{fontSize:32,fontWeight:'700',color:C.ink,lineHeight:40},
 muted:{color:C.muted,fontSize:13,lineHeight:19,fontFamily:font},bold:{color:C.ink,fontSize:15,lineHeight:22,fontWeight:'600',fontFamily:font},
 card:{minWidth:0,maxWidth:'100%',backgroundColor:C.white,borderRadius:ios?22:design.radius.card,shadowColor:C.shadow,shadowOpacity:.05,shadowRadius:8,shadowOffset:{width:0,height:2},padding:16,gap:12,borderWidth:1,borderColor:C.line},
 hero:{backgroundColor:C.mint,borderRadius:ios?26:design.radius.panel,padding:22,gap:9},heroAmount:{fontSize:34,color:C.ink,fontWeight:'700',letterSpacing:-1,fontVariant:['tabular-nums']},
 grid:{flexDirection:'row',flexWrap:'wrap',gap:10},metric:{flexBasis:220,flexGrow:1,minWidth:0,backgroundColor:C.white,padding:15,borderRadius:ios?22:design.radius.card,shadowColor:C.shadow,shadowOpacity:.04,shadowRadius:8,shadowOffset:{width:0,height:2},gap:7,borderWidth:1,borderColor:C.line},metricValue:{fontFamily:font,flexShrink:1,fontSize:24,color:C.ink,fontWeight:'600',fontVariant:['tabular-nums']},
 button:{backgroundColor:C.accent,borderRadius:ios?18:design.radius.control,paddingHorizontal:14,paddingVertical:12,minHeight:46,alignItems:'center',justifyContent:'center',flexDirection:'row',gap:8,flexShrink:1},secondary:{backgroundColor:C.white,borderWidth:1,borderColor:C.line},buttonText:{fontFamily:font,color:C.onPrimary,fontSize:14,fontWeight:'600',textAlign:'center',flexShrink:1},actions:{flexDirection:'row',flexWrap:'wrap',gap:8,alignItems:'center',maxWidth:'100%',minWidth:0},
 input:{fontFamily:font,borderWidth:1,borderColor:C.line,borderRadius:ios?18:design.radius.control,paddingHorizontal:14,paddingVertical:12,minHeight:48,backgroundColor:C.input,fontSize:16,color:C.ink},
 row:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:8,minHeight:48},avatar:{width:44,height:44,borderRadius:14,backgroundColor:C.white,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:C.line},dot:{position:'absolute',top:8,right:8,width:7,height:7,borderRadius:4,backgroundColor:C.red},
 banner:{paddingHorizontal:22,paddingBottom:2,alignItems:'flex-start'},nav:{flexDirection:'row',backgroundColor:C.white,borderTopWidth:1,borderTopColor:C.line,paddingHorizontal:8,paddingTop:ios?4:8,paddingBottom:ios?4:6},navItem:{flex:1,alignItems:'center',justifyContent:'center',gap:5,minHeight:54,borderRadius:ios?24:13},
 compactHeaderAction:{width:31,height:40,borderRadius:ios?20:9},compactHeaderBadge:{top:1,right:1,minWidth:14,height:14,borderRadius:7,paddingHorizontal:2},
 productHead:{flexDirection:'row',gap:12,alignItems:'center'},productCardTop:{flexDirection:'row',alignItems:'flex-start',gap:8},productIcon:{width:58,height:58,borderRadius:14,backgroundColor:C.mint,alignItems:'center',justifyContent:'center'},productPrice:{fontSize:17,fontWeight:'700',color:C.ink,fontVariant:['tabular-nums']},productFooter:{borderTopWidth:1,borderTopColor:C.line,paddingTop:10,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'},
 actionMenuTrigger:{width:44,height:44,borderRadius:ios?22:13,alignItems:'center',justifyContent:'center',backgroundColor:C.mint},actionMenuOverlay:{flex:1},actionMenu:{position:'absolute',width:216,paddingVertical:6,backgroundColor:C.white,borderRadius:ios?22:design.radius.card,borderWidth:1,borderColor:C.line,elevation:8,shadowColor:C.shadow,shadowOpacity:.12,shadowRadius:14,shadowOffset:{width:0,height:4}},actionMenuItem:{minHeight:48,flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:14},actionMenuText:{fontSize:14,color:C.ink,fontWeight:'500'},
 chip:{paddingVertical:10,paddingHorizontal:13,marginRight:8,borderRadius:12,backgroundColor:C.white,minHeight:44,borderWidth:1,borderColor:C.line},chipActive:{backgroundColor:C.green,borderColor:C.green},error:{color:C.red,lineHeight:21,padding:12,backgroundColor:C.error,borderRadius:12},toast:{backgroundColor:C.green,padding:12,alignItems:'center'},cartPopup:{marginHorizontal:12,marginBottom:8,padding:12,borderRadius:18,backgroundColor:C.popup,flexDirection:'row',alignItems:'center',gap:10,elevation:10,shadowColor:C.shadow,shadowOpacity:.22,shadowRadius:12,shadowOffset:{width:0,height:5}},cartPopupIcon:{width:40,height:40,borderRadius:13,backgroundColor:C.green,alignItems:'center',justifyContent:'center'},cartPopupTitle:{color:C.onPopup,fontSize:12,fontWeight:'700'},cartPopupName:{color:C.onPopup,fontSize:16,fontWeight:'700'},cartPopupMeta:{color:C.onPopup,fontSize:12},sectionTag:{fontSize:11,color:C.muted,marginBottom:8,letterSpacing:1},
 formFooter:{padding:16,gap:8,backgroundColor:C.white,borderTopWidth:1,borderTopColor:C.line},formColumns:{flexDirection:'row',flexWrap:'wrap',gap:12,alignItems:'flex-end'},formColumn:{flexGrow:1,flexBasis:135},
 documentLine:{gap:8,padding:10,borderWidth:1,borderColor:C.line,borderRadius:10,backgroundColor:C.white},
 receiptTable:{minWidth:720,flexGrow:1,borderWidth:1,borderColor:C.line,borderRadius:8,overflow:'hidden'},receiptRow:{flexDirection:'row',backgroundColor:C.white},receiptHead:{backgroundColor:C.mint},receiptAlternate:{backgroundColor:C.bg},receiptCell:{width:95,padding:9,borderRightWidth:1,borderBottomWidth:1,borderColor:C.line,color:C.ink,fontSize:12},receiptNum:{width:46,textAlign:'center'},receiptName:{minWidth:230,flex:1},receiptMoney:{textAlign:'right',fontVariant:['tabular-nums']},receiptTotals:{borderTopWidth:1,borderTopColor:C.line,paddingTop:6,gap:2},
 pagination:{gap:8,paddingVertical:2},paginationRow:{gap:7,alignItems:'center',paddingRight:4},pageButton:{width:42,height:42,borderRadius:12,backgroundColor:C.mint,borderWidth:1,borderColor:C.line,alignItems:'center',justifyContent:'center'},pageButtonActive:{backgroundColor:C.green,borderColor:C.green},pageButtonDisabled:{opacity:.35},pageButtonText:{color:C.green,fontSize:15,fontWeight:'700',fontVariant:['tabular-nums']},pageButtonTextActive:{color:C.onAccent},pageEllipsis:{width:28,height:42,alignItems:'center',justifyContent:'center'},
 dateField:{borderWidth:1,borderColor:C.line,borderRadius:12,paddingHorizontal:14,minHeight:48,backgroundColor:C.input,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},dateFieldText:{fontSize:16,color:C.ink},dateFieldIcon:{fontSize:20,color:C.green},modalScrim:{flex:1,backgroundColor:C.scrim,justifyContent:'center',padding:18},calendarHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},calendarNav:{width:42,height:42,borderRadius:12,backgroundColor:C.mint,alignItems:'center',justifyContent:'center'},calendarNavText:{fontSize:27,color:C.green,lineHeight:31},calendarTitle:{fontSize:17,fontWeight:'700',color:C.ink,textTransform:'capitalize'},calendarGrid:{flexDirection:'row',flexWrap:'wrap'},weekday:{width:'14.2857%',height:38,textAlign:'center',textAlignVertical:'center',fontSize:12,color:C.muted,fontWeight:'600'},calendarDay:{width:'14.2857%',height:42,alignItems:'center',justifyContent:'center',borderRadius:12},calendarDayText:{fontSize:15,color:C.ink},calendarSelected:{backgroundColor:C.green},calendarSelectedText:{color:C.onAccent,fontWeight:'700'},timeRow:{flexDirection:'row',alignItems:'center'},
});
};

export function Icon({name,size=22,color}:{name:string;size?:number;color?:string}){
 const {C,styles}=useTheme();
 const paths:Record<string,string>={search:'M21 21l-5-5 M18 10.5a7.5 7.5 0 1 1-15 0a7.5 7.5 0 1 1 15 0',person:'M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2 M16 7a4 4 0 1 1-8 0a4 4 0 1 1 8 0',settings:'M4 7h16 M4 17h16 M9 4v6 M15 14v6',journal:'M5 4h14v16H5z M9 8h6 M9 12h6 M9 16h4',lock:'M6 10h12v11H6z M8 10V7a4 4 0 0 1 8 0v3',intake:'M12 3v11 M8 10l4 4 4-4 M5 12 3 16v5h18v-5l-2-4 M3 16h5l2 2h4l2-2h5',draft:'M14 3H5v18h14V8l-5-5 M14 3v5h5 M8 12h8 M8 16h5',chevronLeft:'M15 6l-6 6 6 6',chevronRight:'M9 6l6 6-6 6',home:'M3 10 12 3 21 10 M5 9v12h5v-7h4v7h5V9',bag:'M5 7h14l1 14H4L5 7 M9 7V5a3 3 0 0 1 6 0v2',box:'m3 7 9-5 9 5v10l-9 5-9-5V7 m0 0 9 5 9-5 M12 12v10 M8 4l9 5',arrows:'M4 7h16m-4-4 4 4-4 4 M20 17H4m4-4-4 4 4 4',bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M9 21h6',scan:'M8 3H3v5 M16 3h5v5 M21 16v5h-5 M8 21H3v-5 M7 12h10',plus:'M12 5v14 M5 12h14',camera:'M8 5l2-2h4l2 2h5v16H3V5h5',image:'M3 3h18v18H3V3 M3 16l6-6 6 6 3-3 3 3',close:'M6 6l12 12 M18 6 6 18',minus:'M5 12h14',chart:'M4 21V11 M12 21V3 M20 21V7',refresh:'M20 7v5h-5 M20 12a8 8 0 1 1-2.34-5.66L20 12',edit:'M12 20h9 M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4 11.5-11.5z',trash:'M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6 M10 11v5 M14 11v5',restore:'M3 12a9 9 0 1 0 2.64-6.36L3 8 M3 3v5h5'};
 return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color||C.green} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">{name==='more'?<><Rect x={3} y={3} width={7} height={7} rx={2}/><Rect x={14} y={3} width={7} height={7} rx={2}/><Rect x={3} y={14} width={7} height={7} rx={2}/><Rect x={14} y={14} width={7} height={7} rx={2}/></>:name==='moreVertical'?<><Circle cx={12} cy={5} r={1.2}/><Circle cx={12} cy={12} r={1.2}/><Circle cx={12} cy={19} r={1.2}/></>:<Path d={paths[name]||paths.box}/>} {name==='camera'&&<Circle cx={12} cy={12} r={4}/>}</Svg>;
}

const ThemeContext=createContext({C:light,styles:makeStyles(light),mode:'system' as ThemeMode,isDark:false,ios:false,themeStyle:'whatsapp' as ThemeStyle,setStyle:(_style:ThemeStyle)=>{},setMode:(_mode:ThemeMode)=>{}});
export const useTheme=()=>useContext(ThemeContext);
export function ThemeProvider({children}:{children:React.ReactNode}){
 const system=useColorScheme(),[mode,setPreference]=useState<ThemeMode>('system'),[loaded,setLoaded]=useState(false),[themeStyle,setStyle]=useState<ThemeStyle>('whatsapp'),[styleLoaded,setStyleLoaded]=useState(false);
 useEffect(()=>{let live=true;void AsyncStorage.getItem('mobipart.theme').then(value=>{if(live&&(value==='light'||value==='dark'||value==='system'))setPreference(value);}).catch(()=>{}).finally(()=>{if(live)setLoaded(true);});return()=>{live=false;};},[]);
 useEffect(()=>{if(loaded)void AsyncStorage.setItem('mobipart.theme',mode).catch(()=>{});},[mode,loaded]);
 useEffect(()=>{let live=true;void AsyncStorage.getItem('mobipart.themeStyle').then(value=>{const saved=[...iosOptions,...classicOptions].find(([key])=>key===value);if(live&&saved)setStyle(saved[0]);}).catch(()=>{}).finally(()=>{if(live)setStyleLoaded(true);});return()=>{live=false;};},[]);
 useEffect(()=>{if(styleLoaded)void AsyncStorage.setItem('mobipart.themeStyle',themeStyle).catch(()=>{});},[themeStyle,styleLoaded]);
 const isDark=mode==='dark'||(mode==='system'&&system==='dark');
 const value=useMemo(()=>{
  const appearance=isDark?'dark':'light';
  const ios=isIosTheme(themeStyle);
  const colors=themeStyle==='ios-glass'||themeStyle==='ios-matte'?iosThemes[themeStyle][appearance]:accents[themeStyle][appearance];
  const C={...(isDark?dark:light),...colors};
  return {C,styles:makeStyles(C,ios),mode,isDark,ios,themeStyle,setStyle,setMode:setPreference};
 },[mode,isDark,themeStyle]);
 useEffect(()=>{
  if(Platform.OS!=='web')return;
  const page=document.documentElement;
  page.style.colorScheme=isDark?'dark':'light';
  page.dataset.crmTheme=value.themeStyle;
  page.dataset.crmScheme=isDark?'dark':'light';
  for(const [key,color] of Object.entries(value.C))page.style.setProperty('--crm-'+key,color);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',value.C.bg);
 },[value,isDark]);
 return <ThemeContext.Provider value={value}><StatusBar style={isDark?'light':'dark'}/>{children}</ThemeContext.Provider>;
}
export function ThemeSettings({showTitle=true}:{showTitle?:boolean}){
 const {C,styles,isDark,mode,setMode,themeStyle,setStyle}=useTheme();
 return <Card>
  {showTitle&&<Title>Оформление</Title>}
  <Label>Режим</Label>
  <View style={styles.actions}>{([['system','Как в системе'],['light','Светлая'],['dark','Тёмная']] as const)
   .map(([value,title])=><Button key={value} secondary={mode!==value} title={title} onPress={()=>setMode(value)}/>)}</View>
  <Label>Стиль интерфейса</Label>
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
   {iosOptions.map(([key,title,description])=>{
    const selected=themeStyle===key;
    const colors=iosThemes[key][isDark?'dark':'light'];
    return <Pressable key={key} accessibilityRole="button" accessibilityLabel={title} accessibilityState={{selected}} onPress={()=>setStyle(key)}
     style={{flexGrow:1,flexBasis:130,minWidth:0,gap:5,padding:9,borderRadius:17,borderWidth:1,borderColor:selected?C.green:C.line,backgroundColor:C.white}}>
     <View {...(Platform.OS==='web'?{dataSet:{appearancePreview:key}}:{})} style={{height:45,borderRadius:11,backgroundColor:colors.bg,alignItems:'center',justifyContent:'center'}}>
      <View style={{height:26,width:'78%',borderRadius:14,backgroundColor:colors.white,alignItems:'center',justifyContent:'space-evenly',flexDirection:'row'}}>
       {['home','bag','more'].map(icon=><Icon key={icon} name={icon} size={13} color={colors.green}/>)}
      </View>
     </View>
     <Text style={styles.bold}>{title}</Text>
     <Label>{description}</Label>
    </Pressable>;
   })}
  </View>
  <View style={styles.actions}>{classicOptions.map(([key,title])=>
   <Button key={key} secondary={themeStyle!==key} title={title} onPress={()=>setStyle(key)}/>)}</View>
 </Card>;
}
