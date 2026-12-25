import React from 'react';
import {ScrollView,View} from 'react-native';
import {day,format,type Movement,type Store} from './domain';
import {stockReceipt} from './receipt';
import {Button,Card,Label,Row,Title,useTheme} from './ui';

export function SupplierInvoicePreview({store,movement,backLabel,onBack}:{
 store:Store;movement:Movement;backLabel:string;onBack:()=>void;
}){
 const {styles}=useTheme();
 const current=store.movements.find(item=>item.id===movement.id);
 if(!current||current.voided||current.documentHidden)return <Card>
  <Label>{current?.documentHidden?'Документ в корзине.':'Накладная недоступна.'}</Label>
  <Button secondary title={backLabel} onPress={onBack}/>
 </Card>;
 const invoice=stockReceipt(store,current);
 return <ScrollView style={{flexShrink:1}} contentContainerStyle={styles.content}>
  <View style={[styles.actions,{justifyContent:'space-between',alignItems:'center'}]}>
   <Title>Накладная {invoice.number}</Title>
   <Button secondary title={backLabel} onPress={onBack}/>
  </View>
  <Card>
   <Label>{invoice.stockDocument?.party} · {day(new Date(invoice.at))}</Label>
   {invoice.lines.map((line,index)=><Row key={line.productId+'-'+index} title={line.name}
    sub={line.qty+' '+(line.unit||'шт.')} value={format(line.cost)+' за ед.'}/>)}
   <Row title="Итого" value={format(invoice.total)}/>
   {invoice.remaining>0&&<Row title="В долг по накладной" value={format(invoice.remaining)}/>}
  </Card>
 </ScrollView>;
}
