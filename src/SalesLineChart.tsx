import React,{useState} from 'react';
import {Pressable,View} from 'react-native';
import {Text} from './InterfaceTypography';
import Svg,{Circle,G,Line,Path,Rect,Text as SvgText} from 'react-native-svg';
import {useCurrencyDisplay} from './CurrencyDisplay';
import type {SalesDay} from './salesChart';
import {Card,Label,Title,useTheme} from './ui';

const shortDate=(date:string)=>date.slice(8,10)+'.'+date.slice(5,7);
function axisMoney(som:number){return Math.abs(som)>=1000000?(som/1000000).toLocaleString('ru-RU',{maximumFractionDigits:1})+' млн':Math.abs(som)>=1000?(som/1000).toLocaleString('ru-RU',{maximumFractionDigits:1})+' тыс':som.toLocaleString('ru-RU',{maximumFractionDigits:1});}
export function SalesLineChart({data,monthly=false}:{data:SalesDay[];monthly?:boolean}){
 const {format,unit,amount}=useCurrencyDisplay();
 const {C}=useTheme(),[selected,setSelected]=useState<{date:string}|null>(null),[measuredWidth,setMeasuredWidth]=useState(0);
 if(!data.length)return null;
 const found=selected?data.findIndex(point=>point.date===selected.date):-1,index=found>=0?found:data.length-1,current=data[index];
 const min=Math.min(0,...data.map(p=>p.value)),rawMax=Math.max(0,...data.map(p=>p.value)),max=rawMax===0&&min===0?100:rawMax,range=max-min;
 const width=Math.max(240,measuredWidth||640),height=228,left=68,right=22,top=18,bottom=36,plot=width-left-right;
 const x=(i:number)=>data.length===1?left+plot/2:left+i*plot/(data.length-1),y=(value:number)=>top+(max-value)/range*(height-top-bottom);
 const path=data.map((point,i)=>(i?'L':'M')+x(i)+','+y(point.value)).join(' '),total=data.reduce((sum,p)=>sum+p.value,0);
 const pick=(i:number)=>setSelected({date:data[i].date}),labels=new Set(width<420?[0,Math.round((data.length-1)/2),data.length-1]:[0,Math.round((data.length-1)/4),Math.round((data.length-1)/2),Math.round((data.length-1)*3/4),data.length-1]);
 const dateLabel=(date:string)=>monthly?date.slice(5,7)+'.'+date.slice(0,4):shortDate(date);
 return <Card><Title>Продажи {monthly?'по месяцам':'по дням'}</Title><Text style={{color:C.green,fontWeight:'700',fontSize:22}}>{format(total)}</Text><Label>Продажи со скидками за вычетом возвратов в день возврата. Оплаты долгов не включены. Ось сумм — {unit}.</Label>
  <View onLayout={event=>setMeasuredWidth(event.nativeEvent.layout.width)}><Svg width="100%" height={228} viewBox={`0 0 ${width} ${height}`} accessibilityLabel="Линейный график продаж по дням">
   {[0,1,2,3,4].map(i=>{const value=max-range*i/4,at=y(value);return <G key={i}><Line x1={left} x2={width-right} y1={at} y2={at} stroke={C.line}/><SvgText x={left-8} y={at+4} fill={C.muted} fontSize={12} textAnchor="end">{axisMoney(amount(value))}</SvgText></G>;})}
   {min<0&&max>0&&<Line x1={left} x2={width-right} y1={y(0)} y2={y(0)} stroke={C.muted} strokeDasharray="4 4"/>}
   <Path d={path} fill="none" stroke={C.green} strokeWidth={3} strokeLinejoin="round"/>
   <Line x1={x(index)} x2={x(index)} y1={top} y2={height-bottom} stroke={C.muted} strokeDasharray="3 4"/>
   {data.map((point,i)=><G key={point.date} onPress={()=>pick(i)}><Circle cx={x(i)} cy={y(point.value)} r={i===index?5:3} fill={C.green}/><Rect x={Math.max(left,x(i)-plot/Math.max(2,data.length-1)/2)} y={top} width={plot/Math.max(1,data.length-1)} height={height-top} fill="transparent"/>{labels.has(i)&&<SvgText x={x(i)} y={height-8} fill={C.muted} fontSize={12} textAnchor="middle">{dateLabel(point.date)}</SvgText>}</G>)}
  </Svg></View>
  <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
   <Pressable accessibilityRole="button" accessibilityLabel="Предыдущий день продаж" disabled={index===0} onPress={()=>pick(index-1)} style={{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center',opacity:index===0?.35:1}}><Text style={{color:C.green,fontSize:24}}>‹</Text></Pressable>
   <Text accessibilityLiveRegion="polite" style={{flex:1,textAlign:'center',color:C.ink}}>{dateLabel(current.date)} · {format(current.value)}</Text>
   <Pressable accessibilityRole="button" accessibilityLabel="Следующий день продаж" disabled={index===data.length-1} onPress={()=>pick(index+1)} style={{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center',opacity:index===data.length-1?.35:1}}><Text style={{color:C.green,fontSize:24}}>›</Text></Pressable>
  </View>
  {!data.some(p=>p.value!==0)&&<Label>За выбранный период сумма продаж за вычетом возвратов — {format(0)}.</Label>}
 </Card>;
}
