import React,{useEffect,useMemo,useState} from 'react';
import {KeyboardAvoidingView,Modal,Platform,Pressable,ScrollView,useWindowDimensions,View} from 'react-native';
import {Text,TextInput} from './InterfaceTypography';
import {randomUUID} from 'expo-crypto';
import {day,format as formatSom,type Command,type Movement,type Store} from './domain';
import {prepareReceiptImport,receiptQuote,type ReceiptItem} from './receiptQuote';
import {receiptPriceHistory} from './productImport';
import {pickProductImportFile} from './pickProductImportFile';
import {SupplierInvoicePreview} from './SupplierInvoicePreview';
import {DateTimeField} from './DateTimeField';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {Button,Card,Field,Label,Row,Title,useTheme} from './ui';

type Receipt=Extract<Command,{type:'supplierReceipt'}>;
function ReceiptQuantity({name,qty,onChange,onValidityChange,busy,width}:{name:string;qty:number;onChange:(qty:number)=>void;onValidityChange:(valid:boolean)=>void;busy:boolean;width:number}){
 const {C,styles}=useTheme();const [draft,setDraft]=useState(String(qty));
 useEffect(()=>setDraft(String(qty)),[qty]);
 function change(raw:string){const digits=raw.replace(/[^0-9]/g,'').slice(0,7);setDraft(digits);const value=Number(digits);const valid=digits.length>0&&Number.isSafeInteger(value)&&value>=1&&value<=1_000_000;onValidityChange(valid);if(valid)onChange(value);}
 const control=(delta:number)=><Pressable accessibilityRole="button" accessibilityLabel={(delta<0?'Уменьшить количество ':'Увеличить количество ')+name} disabled={busy||(delta<0?qty<=1:qty>=1_000_000)} onPress={()=>{const value=qty+delta;setDraft(String(value));onValidityChange(true);onChange(value);}} style={{width:28,height:40,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:C.line,borderRadius:6,opacity:busy||(delta<0?qty<=1:qty>=1_000_000)?.4:1}}><Text style={{color:C.green,fontSize:20}}>{delta<0?'−':'+'}</Text></Pressable>;
 return <View style={{width,flexDirection:'row',alignItems:'center',justifyContent:'flex-end',gap:2}}>{control(-1)}<TextInput accessibilityLabel={'Количество · '+name} editable={!busy} keyboardType="number-pad" value={draft} onChangeText={change} selectTextOnFocus style={[styles.input,{width:width-60,minWidth:38,minHeight:40,paddingHorizontal:2,paddingVertical:6,textAlign:'center',fontSize:14}]}/>{control(1)}</View>;
}
export function ReceiptCheckout({store,items,costs,busy,blocked,onClose,onConfirm,onQuantityChange,onCostChange,onImport,onRemove}:{
 store:Store;items:ReceiptItem[];costs:Record<string,string>;busy:boolean;blocked:boolean;onClose:()=>void;
 onConfirm:(command:Receipt)=>Promise<boolean>;onQuantityChange:(id:string,qty:number)=>void;onCostChange:(id:string,value:string)=>void;
 onImport:(items:ReturnType<typeof prepareReceiptImport>)=>void;onRemove:(id:string)=>void;
}){
 const {styles,C}=useTheme(),{format}=useCurrencyDisplay(),{width}=useWindowDimensions();
 const narrow=width<420,qtyWidth=narrow?104:126,priceWidth=narrow?82:140;
 const [supplier,setSupplier]=useState(''),[query,setQuery]=useState(''),[showSuppliers,setShowSuppliers]=useState(false);
 const [reading,setReading]=useState(false),[fileName,setFileName]=useState('');
 const [previous,setPrevious]=useState<Movement>();
 const supplierName=store.suppliers?.find(item=>item.id===supplier)?.name||'';
 const history=useMemo(()=>receiptPriceHistory(store.movements,supplierName),[store.movements,supplierName]);
 const [invalidQuantities,setInvalidQuantities]=useState<Record<string,boolean>>({});
 const [partial,setPartial]=useState(false),[payment,setPayment]=useState('0'),[due,setDue]=useState(()=>day()),[error,setError]=useState('');
 let lines:Receipt['lines']=[],total=0,paid=0,issue='';
 try{({lines,total,paid}=receiptQuote(items,costs,partial,payment));
 }catch(e){issue=e instanceof Error?e.message:String(e);}
 const invalidQuantity=items.some(item=>invalidQuantities[item.product.id]);
 const disabled=busy||reading;
 const matches=(store.suppliers||[]).filter(s=>!s.archived&&(s.name+' '+s.phone).toLowerCase().includes(query.toLowerCase()));
 const confirm=async()=>{setError('');if(!supplier){setError('Выберите поставщика.');return;}if(invalidQuantity){setError('Укажите количество от 1 до 1 000 000.');return;}if(issue){setError(issue);return;}try{await onConfirm({type:'supplierReceipt',supplierId:supplier,lines,...(partial?{paid,due}:{})});}catch(e){setError(e instanceof Error?e.message:String(e));}};
 async function importInvoice(){
  if(disabled)return;
  setReading(true);setError('');
  try{
   const file=await pickProductImportFile('receipt');
   if(!file)return;
   onImport(prepareReceiptImport(file.rows,store.products,items,randomUUID));
   setFileName(file.name);
  }catch(e){setError(e instanceof Error?e.message:String(e));}
  finally{setReading(false);}
 }
 return <Modal visible transparent animationType="fade" onRequestClose={()=>{if(previous)setPrevious(undefined);else if(!disabled)onClose();}}><KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={styles.modalScrim}><View style={{width:'100%',maxWidth:820,maxHeight:'94%',alignSelf:'center',backgroundColor:C.bg,borderRadius:16,overflow:'hidden'}}>
  {previous&&<SupplierInvoicePreview store={store} movement={previous} backLabel="Назад к приёмке" onBack={()=>setPrevious(undefined)}/>}
  <ScrollView style={previous?{display:'none'}:{flexShrink:1}} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
  <View style={[styles.actions,{justifyContent:'space-between'}]}><Title>Оформление приёмки</Title><Button secondary disabled={disabled} title="Назад в корзину" onPress={onClose}/></View>
  <Card><Title>Поставщик</Title><Label>Поиск поставщика</Label><TextInput accessibilityLabel="Поиск поставщика" value={query} placeholder="Название или телефон" placeholderTextColor={C.muted} onFocus={()=>setShowSuppliers(true)} onChangeText={value=>{setQuery(value);setSupplier('');setShowSuppliers(true);}} style={styles.input}/>{!!supplier&&<Label>Поставщик выбран</Label>}{showSuppliers&&matches.slice(0,12).map(s=><Row key={s.id} title={s.name} sub={s.phone} value="Выбрать" onPress={()=>{setSupplier(s.id);setQuery(s.name);setShowSuppliers(false);}}/>)}{showSuppliers&&!matches.length&&<Label>Поставщик не найден. Добавьте его в разделе «Настройки → Поставщики».</Label>}</Card>
  <Card><Title>Состав накладной</Title>
   <View style={styles.actions}>
    <Button secondary title={reading?'Читаем файл…':'Загрузить Excel или CSV'} disabled={disabled||items.length>=100} onPress={()=>void importInvoice()}/>
    {history.lastInvoice&&<Button secondary title="Предыдущая накладная" disabled={disabled} onPress={()=>setPrevious(history.lastInvoice)}/>}
   </View>
   {fileName?<Label>{fileName} · Проверьте количество и цены перед приёмкой.</Label>:!items.length&&<Label>В таблице укажите название или артикул, количество и закупочную цену за единицу в сомах.</Label>}
   {!items.length&&<Label>В накладной пока нет товаров.</Label>}
   <View style={{flexDirection:'row',alignItems:'center',gap:8,paddingVertical:6,borderBottomWidth:1,borderBottomColor:C.line}}><Text style={[styles.muted,{flex:1,minWidth:0,fontSize:12}]}>Товар</Text><Text style={[styles.muted,{width:qtyWidth,textAlign:'right',fontSize:12}]}>Кол-во</Text><Text style={[styles.muted,{width:priceWidth,textAlign:'right',fontSize:12}]}>Цена, сом</Text></View>
   {items.map(({product,qty,isNew})=>{
    const old=!isNew?history.prices.get(product.id):undefined;
    return <View key={product.id} style={styles.documentLine}>
     <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
      <Text style={[styles.bold,{flex:1,minWidth:0,fontSize:14}]}>{product.name}</Text>
      <ReceiptQuantity name={product.name} qty={qty} width={qtyWidth} busy={disabled} onChange={value=>onQuantityChange(product.id,value)} onValidityChange={valid=>setInvalidQuantities(current=>({...current,[product.id]:!valid}))}/>
      <TextInput accessibilityLabel={'Закупочная цена, сом · '+product.name} keyboardType="decimal-pad" editable={!disabled} placeholderTextColor={C.muted} value={costs[product.id]??String(product.cost/100)} onChangeText={value=>onCostChange(product.id,value)} style={[styles.input,{width:priceWidth,minHeight:40,paddingVertical:6,paddingHorizontal:8,textAlign:'right',fontSize:16}]}/>
     </View>
     <View style={[styles.actions,{justifyContent:'space-between',alignItems:'center'}]}>
      {old?<Pressable accessibilityRole="button" accessibilityLabel={'Предыдущая накладная для '+product.name} disabled={disabled} onPress={()=>setPrevious(old.invoice)}>
       <Text style={{color:C.green,fontSize:13}}>Было {formatSom(old.cost)} · {old.invoice.documentNumber||day(new Date(old.invoice.at))}</Text>
      </Pressable>:isNew?<Label>Новый товар</Label>:<Label>Предыдущей закупки нет</Label>}
      <Pressable accessibilityRole="button" accessibilityLabel={'Убрать '+product.name+' из накладной'} disabled={disabled} onPress={()=>onRemove(product.id)}><Text style={{color:C.muted,fontSize:13,padding:5}}>Убрать</Text></Pressable>
     </View>
    </View>;
   })}
   <View style={{alignItems:'flex-end',paddingTop:8}}><Text style={[styles.bold,{color:C.green}]}>Итого: {format(total)}</Text></View></Card>
  <Card><Title>Оплата поставщику</Title><View style={styles.actions}><Button secondary={partial} title="Оплачено полностью" onPress={()=>setPartial(false)}/><Button secondary={!partial} title="Частично или в долг" onPress={()=>setPartial(true)}/></View>{partial&&<><Field label="Оплачено, сом" numeric value={payment} onChange={setPayment}/>{!issue&&paid<total&&<><Row title="Остаток долга" value={format(total-paid)}/><DateTimeField label="Срок оплаты" date={due} time="12:00" showTime={false} onChange={setDue}/></>}</>}</Card>
  {!!(error||issue||invalidQuantity)&&<Text style={styles.error}>{error||issue||(invalidQuantity?'Укажите количество от 1 до 1 000 000.':'')}</Text>}<Button title={busy?'Подождите…':'Провести приёмку'} disabled={disabled||blocked||!!issue||invalidQuantity||!items.length} onPress={()=>void confirm()}/>
 </ScrollView></View></KeyboardAvoidingView></Modal>;
}
