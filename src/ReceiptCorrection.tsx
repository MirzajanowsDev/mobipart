import React,{useState} from 'react';
import {TextInput,View} from 'react-native';
import {money,type Command,type Movement,type Product} from './domain';
import {Button,Card,Label,Title,useTheme} from './ui';

type Props={
 receipt:Movement;
 products:Product[];
 busy:boolean;
 onClose:()=>void;
 onSave:(command:Command)=>Promise<boolean>;
};

export function ReceiptCorrection({receipt,products,busy,onClose,onSave}:Props){
 const {styles}=useTheme();
 const [lines,setLines]=useState(()=> (receipt.lines??[]).map(line=>({
  productId:line.productId,name:line.name,qty:String(line.qty),cost:String(line.cost/100),
 })));
 const [selected,setSelected]=useState<number|'add'|null>(null);
 const [query,setQuery]=useState('');
 const [error,setError]=useState('');
 const term=query.trim().toLocaleLowerCase();
 const matches=term?products.filter(product=>!product.archived&&
  !lines.some((line,index)=>index!==selected&&line.productId===product.id)&&
  [product.name,product.article,product.code].some(value=>value?.toLocaleLowerCase().includes(term))).slice(0,8):[];
 function update(index:number,fields:Partial<(typeof lines)[number]>){
  setLines(current=>current.map((line,i)=>i===index?{...line,...fields}:line));
 }
 function openPicker(target:number|'add'|null){
  setSelected(target);
  setQuery('');
 }
 function chooseProduct(product:Product){
  const fields={productId:product.id,name:product.name,cost:String(product.cost/100)};
  if(selected==='add')setLines(current=>[...current,{...fields,qty:'1'}]);
  else if(selected!==null)update(selected,fields);
  openPicker(null);
 }
 const picker=<>
  <TextInput style={styles.input} accessibilityLabel="Поиск товара для накладной" placeholder="Название, артикул или штрихкод" value={query} onChangeText={setQuery} editable={!busy}/>
  {term&&!matches.length&&<Label>Товары не найдены.</Label>}
  {matches.map(product=><Button key={product.id} secondary disabled={busy} title={product.name+(product.article?' · '+product.article:'')} onPress={()=>chooseProduct(product)}/>)}
 </>;
 async function save(){
  setError('');
  try{
   const items=lines.map(line=>{
    const qty=Number(line.qty);
    if(!/^\d+$/.test(line.qty.trim())||qty<1||qty>1_000_000)throw Error('Укажите целое количество от 1 до 1 000 000.');
    return {productId:line.productId,qty,cost:money(line.cost)};
   });
   if(await onSave({type:'supplierReceiptUpdate',receiptId:receipt.id,expectedReceipt:receipt,lines:items}))onClose();
  }catch(e){setError(e instanceof Error?e.message:String(e));}
 }
 return <Card>
  <Title>Исправить накладную · {receipt.documentNumber}</Title>
  <Label>Исправления пересчитают остатки и сумму этой накладной.</Label>
  {lines.map((line,index)=><View key={line.productId} style={styles.documentLine}>
   <Title>{line.name}</Title>
   <View style={{flexDirection:'row',gap:8}}>
    <View style={{flex:1}}><Label>Количество</Label><TextInput style={styles.input} accessibilityLabel={'Количество · '+line.name} keyboardType="number-pad" editable={!busy} value={line.qty} onChangeText={qty=>update(index,{qty})}/></View>
    <View style={{flex:1}}><Label>Закупочная, сом</Label><TextInput style={styles.input} accessibilityLabel={'Закупочная · '+line.name} keyboardType="decimal-pad" editable={!busy} value={line.cost} onChangeText={cost=>update(index,{cost})}/></View>
   </View>
   <View style={styles.actions}>
    <Button secondary disabled={busy} title={selected===index?'Закрыть поиск':'Заменить товар'} onPress={()=>openPicker(selected===index?null:index)}/>
    <Button secondary disabled={busy} title="Убрать строку" onPress={()=>{setLines(current=>current.filter((_,i)=>i!==index));openPicker(null);}}/>
   </View>
   {selected===index&&picker}
  </View>)}
  {!lines.length&&<Label>Добавьте хотя бы один товар для сохранения накладной.</Label>}
  <Button secondary disabled={busy||lines.length>=100} title={selected==='add'?'Закрыть поиск':'Добавить товар'} onPress={()=>openPicker(selected==='add'?null:'add')}/>
  {selected==='add'&&picker}
  {!!error&&<Label>{error}</Label>}
  <Button disabled={busy||!lines.length} title="Сохранить исправления" onPress={()=>void save()}/>
  <Button secondary disabled={busy} title="Отменить редактирование" onPress={onClose}/>
 </Card>;
}
