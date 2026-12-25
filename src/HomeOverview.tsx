import React,{useMemo} from 'react';
import {Pressable,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {empty,reportPeriodBounds,storeReport,type Store} from './domain';
import {salesByDay} from './salesChart';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {Icon,useTheme} from './ui';

export function HomeActions({onSale,onExpense,onScan}:{onSale:()=>void;onExpense:()=>void;onScan:()=>void}){
 const {C,styles}=useTheme();
 const actions=[{title:'Продажа',icon:'bag',onPress:onSale},{title:'Расход',icon:'minus',onPress:onExpense},{title:'QR / код',icon:'scan',onPress:onScan}];
 return <View style={{flexDirection:'row',gap:6}}>
  {actions.map(({title,icon,onPress})=><Pressable key={title} accessibilityRole="button" accessibilityLabel={title} onPress={onPress}
   style={({pressed})=>({flex:1,minWidth:0,minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',columnGap:4,paddingHorizontal:4,borderRadius:14,backgroundColor:pressed?C.mint:C.white,borderWidth:1,borderColor:C.line})}>
   <Icon name={icon} size={15} color={C.green}/>
   <Text style={[styles.bold,{fontSize:12,flexShrink:1}]}>{title}</Text>
  </Pressable>)}
 </View>;
}

export function HomeOverview({movements,today,onOpen}:{movements:Store['movements'];today:string;onOpen:()=>void}){
 const {C,styles}=useTheme();
 const {format}=useCurrencyDisplay();
 const {days,salesRevenue,expenses,netProfit}=useMemo(()=>{
  const {since,until}=reportPeriodBounds('week',today,today);
  // Only the period's financial figures are used here.
  const report=storeReport({...empty(),movements},since,until);
  return {...report,days:salesByDay(movements,since,until)};
 },[movements,today]);
 const max=Math.max(0,...days.map(d=>d.value)),min=Math.min(0,...days.map(d=>d.value));
 const chartHeight=34,range=max-min||1,baseline=max===0&&min===0?chartHeight-1:max/range*chartHeight;
 return <Pressable accessibilityRole="button" accessibilityLabel="Открыть отчёты за неделю"
  accessibilityHint={`Выручка ${format(salesRevenue)}, расходы ${format(expenses)}, чистая прибыль ${format(netProfit)}`}
  onPress={onOpen} style={({pressed})=>({borderRadius:18,borderWidth:1,borderColor:C.line,backgroundColor:pressed?C.input:C.white,paddingHorizontal:12,paddingVertical:9,gap:6})}>
  <View style={{flexDirection:'row',alignItems:'center',gap:7}}>
   <Icon name="chart" size={17} color={C.green}/>
   <Text style={[styles.bold,{flex:1}]}>Отчёты</Text>
   <Text style={[styles.muted,{fontSize:12}]}>Эта неделя</Text>
   <Icon name="chevronRight" size={15} color={C.muted}/>
  </View>
  <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
   <View style={{flex:1,minWidth:0}}>
    <Text style={[styles.muted,{fontSize:12}]}>Выручка</Text>
    <Text style={[styles.bold,{fontSize:17,fontVariant:['tabular-nums']}]}>{format(salesRevenue)}</Text>
   </View>
   <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{width:'30%',maxWidth:126,height:chartHeight,flexDirection:'row',gap:3}}>
    <View style={{position:'absolute',top:Math.min(chartHeight-1,baseline),left:0,right:0,height:1,backgroundColor:C.line}}/>
    {days.map(({date,value})=>{
     const height=value?Math.max(2,Math.abs(value)/range*chartHeight):2;
     const top=value>0?Math.max(0,baseline-height):Math.min(chartHeight-height,baseline);
     return <View key={date} style={{flex:1,minWidth:0}}><View style={{position:'absolute',left:0,right:0,top,height,borderRadius:3,backgroundColor:value===0?C.line:value>0?C.green:C.red}}/></View>;
    })}
   </View>
  </View>
  <View style={{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',gap:4,borderTopWidth:1,borderTopColor:C.line,paddingTop:5}}>
   <Text style={[styles.muted,{fontSize:12}]}>Расходы <Text style={{color:C.ink,fontWeight:'600'}}>{format(expenses)}</Text></Text>
   <Text style={[styles.muted,{fontSize:12}]}>Чистая прибыль <Text style={{color:netProfit<0?C.red:C.ink,fontWeight:'600'}}>{format(netProfit)}</Text></Text>
  </View>
 </Pressable>;
}
