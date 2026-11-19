import React,{useState} from 'react';
import {Alert,Modal,Platform,Pressable,Text,View} from 'react-native';
import {day,money,type Command,type Product,type Store,type Supplier} from './domain';
import {DateTimeField} from './DateTimeField';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {ActionMenu,Button,Card,Field,Label,Row,Title,useTheme} from './ui';
import {transferSource,type IncomingTransfer} from './branchTransfers';

type Save=(command:Command)=>Promise<boolean>;

export function StockEntry({store,kind,busy,onSave,destination,supplier='',onSelectSupplier,newProducts=[],onNewProduct,onRemoveProduct}:{destination?:string;supplier?:string;onSelectSupplier?:(id:string)=>void;newProducts?:Product[];onNewProduct?:(remaining:number)=>void;onRemoveProduct?:(id:string)=>void;store:Store;kind:'supplierReceipt'|'branchTransferSend';busy:boolean;onSave:Save}){
 const {format}=useCurrencyDisplay();
 const {styles}=useTheme();
 const [search,setSearch]=useState(''),[limit,setLimit]=useState(25);
 const [lines,setLines]=useState<Record<string,{qty:string;cost:string}>>({});
 const [partial,setPartial]=useState(false),[payment,setPayment]=useState('0'),[due,setDue]=useState(()=>day());
 const send=kind==='branchTransferSend';
 const products=store.products.filter(p=>!p.archived);
 const visible=products.filter(p=>(p.name+' '+p.code+' '+(p.article||'')).toLowerCase().includes(search.trim().toLowerCase()));
 const entries=Object.entries(lines);
 let issue='';
 let positions:Extract<Command,{type:'supplierReceipt'}>['lines']=[];
 let total=0,paid=0;
 try{
  positions=entries.map(([productId,line])=>{
   const product=products.find(p=>p.id===productId);
   const qty=Number(line.qty);
   if(!product||!Number.isSafeInteger(qty)||qty<1||qty>1_000_000)throw Error('Проверьте количество в каждой позиции.');
   if(send&&qty>product.stock)throw Error('На складе недостаточно товара: '+product.name);
   return {productId,qty,cost:send?0:money(line.cost)};
  });
  if(!send)positions.push(...newProducts.map(product=>({productId:product.id,qty:product.stock,cost:product.cost,product})));
  total=positions.reduce((sum,line)=>sum+line.qty*line.cost,0);
  if(!Number.isSafeInteger(total)||total>100_000_000_000)throw Error('Сумма накладной превышает допустимый предел.');
  paid=partial?money(payment):total;
  if(paid>total&&positions.length)throw Error('Оплата не может превышать сумму накладной.');
 }catch(error){issue=error instanceof Error?error.message:String(error);}
 const save=async()=>{
  const command:Command=send?{type:kind,lines:positions.map(({productId,qty})=>({productId,qty}))}:{type:kind,supplierId:supplier,lines:positions,...(partial?{paid,due}:{})};
  if(await onSave(command)){setLines({});setPartial(false);setPayment('0');setDue(day());}
 };
 return <>
  {!send&&<Card><Title>Поставщик</Title>{(store.suppliers||[]).map(s=><Row key={s.id} title={s.name} sub={s.phone} value={supplier===s.id?'Выбран':'Выбрать'} onPress={busy||(!!supplier&&(newProducts.length>0||entries.length>0))?undefined:()=>onSelectSupplier?.(s.id)}/>)}{!store.suppliers?.length&&<Label>Сначала добавьте поставщика.</Label>}<Button title={newProducts.length?"Добавить ещё товар":"Принять товары"} disabled={busy||!supplier||entries.length+newProducts.length>=100} onPress={()=>onNewProduct?.(100-entries.length-newProducts.length)}/></Card>}
  <Card><Title>{send?'Товары для передачи · '+destination:'Позиции накладной'}</Title>
   <Field label="Поиск товара, артикула или кода" value={search} onChange={value=>{setSearch(value);setLimit(25);}}/>
   {visible.slice(0,limit).map(p=><Row key={p.id} title={p.name} sub={p.article||p.code} value={lines[p.id]?'Добавлено':'Добавить'} onPress={busy||!!lines[p.id]||entries.length+newProducts.length>=100?undefined:()=>setLines(current=>({...current,[p.id]:{qty:'1',cost:String(p.cost/100)}}))}/>)}
   {!visible.length&&<Label>Товары не найдены.</Label>}
   {limit<visible.length&&<Button secondary title="Показать ещё" onPress={()=>setLimit(limit+25)}/>}
  </Card>
  <Card><Title>Выбрано позиций: {entries.length+newProducts.length}</Title>
   {newProducts.map(p=><Row key={p.id} title={p.name} sub={p.stock+' '+(p.unit||'шт.')+' · '+format(p.cost)} value="Убрать" onPress={busy?undefined:()=>onRemoveProduct?.(p.id)}/>)}
   {entries.map(([id,line])=><View key={id} style={{gap:8}}>
    <Row title={products.find(p=>p.id===id)?.name||id} value="Убрать" onPress={busy?undefined:()=>setLines(current=>{const next={...current};delete next[id];return next;})}/>
    <View style={styles.actions}><Field label="Количество" numeric value={line.qty} onChange={qty=>setLines(current=>({...current,[id]:{...current[id],qty}}))}/>
    {!send&&<Field label="Закупочная цена, сом" numeric value={line.cost} onChange={cost=>setLines(current=>({...current,[id]:{...current[id],cost}}))}/>}</View>
   </View>)}
   {!!issue&&<Label>{issue}</Label>}
   {!send&&!!positions.length&&<>
    <Row title="Сумма накладной" value={format(total)}/>
    <View style={styles.actions}><Button secondary={partial} disabled={busy} title="Оплачено полностью" onPress={()=>setPartial(false)}/><Button secondary={!partial} disabled={busy} title="Частично или в долг" onPress={()=>setPartial(true)}/></View>
    {partial&&<>
     <Field label="Оплачено поставщику, сом" value={payment} onChange={setPayment} numeric/>
     {!issue&&paid<total&&<><Row title="Остаток долга" value={format(total-paid)}/><DateTimeField label="Срок оплаты поставщику" date={due} time="12:00" showTime={false} onChange={setDue}/></>}
    </>}
   </>}
   <Button title={send?'Списать со склада и отправить':'Провести приёмку'} disabled={busy||!!issue||!positions.length||(!send&&!supplier)} onPress={()=>void save()}/>
  </Card>
 </>;
}

export function SupplierPanel({store,busy,onSave}:{store:Store;busy:boolean;onSave:Save}){
 const {C,styles}=useTheme();
 const [editor,setEditor]=useState<Supplier|null>(null),[query,setQuery]=useState('');
 const suppliers=(store.suppliers||[]).filter(s=>!s.archived&&(s.name+' '+s.phone).toLowerCase().includes(query.trim().toLowerCase()));
 async function save(){
  if(!editor)return;
  const {id,name,phone}=editor;
  if(await onSave(id?{type:'supplierUpdate',supplierId:id,name,phone}:{type:'supplierAdd',name,phone}))setEditor(null);
 }
 function archive(supplier:Supplier){
  const remove=()=>void onSave({type:'supplierArchive',supplierId:supplier.id});
  if(Platform.OS==='web'){if(window.confirm('Удалить поставщика «'+supplier.name+'» из списка?'))remove();}
  else Alert.alert('Удалить поставщика?',supplier.name,[{text:'Отмена',style:'cancel'},{text:'Удалить',style:'destructive',onPress:remove}]);
 }
 return <>
  <Button icon="plus" title="Новый поставщик" disabled={busy} onPress={()=>setEditor({id:'',name:'',phone:''})}/>
  <Field label="Поиск поставщика" value={query} onChange={setQuery}/>
  {suppliers.map(s=><Card key={s.id}><View style={{flexDirection:'row',alignItems:'center',gap:8}}>
   <Pressable accessibilityRole="button" accessibilityLabel={'Открыть поставщика '+s.name} disabled={busy} onPress={()=>setEditor(s)} style={{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:12}}>
    <View style={{width:42,height:42,borderRadius:21,backgroundColor:C.mint,alignItems:'center',justifyContent:'center'}}><Text style={[styles.bold,{color:C.green,fontSize:18}]}>{s.name.trim().charAt(0).toLocaleUpperCase()}</Text></View>
    <View style={{flex:1,minWidth:0,gap:3}}><Text style={styles.bold} numberOfLines={1}>{s.name}</Text><Label>{s.phone||'Телефон не указан'}</Label></View>
   </Pressable>
   <ActionMenu compact accessibilityLabel={'Действия поставщика '+s.name} items={[
    {icon:'edit',label:'Изменить',disabled:busy,onPress:()=>setEditor(s)},
    {icon:'trash',label:'Удалить',disabled:busy,destructive:true,onPress:()=>archive(s)},
   ]}/>
  </View></Card>)}
  {!suppliers.length&&<Label>Поставщики не найдены.</Label>}
  {editor&&<Modal visible transparent animationType="fade" onRequestClose={()=>{if(!busy)setEditor(null);}}>
   <View style={styles.modalScrim}><View style={{width:'100%',maxWidth:500,alignSelf:'center'}}>
    <Card><Title>{editor.id?'Изменить поставщика':'Новый поставщик'}</Title>
     <Field label="Название" value={editor.name} onChange={name=>setEditor({...editor,name})} maxLength={120}/>
     <Field label="Телефон" value={editor.phone} onChange={phone=>setEditor({...editor,phone})} maxLength={80}/>
     <View style={styles.actions}><Button secondary title="Отмена" disabled={busy} onPress={()=>setEditor(null)}/>
      <Button title="Сохранить" disabled={busy||!editor.name.trim()} onPress={()=>void save()}/></View>
    </Card>
   </View></View>
  </Modal>}
 </>;
}

export function IncomingTransfersPanel({transfers,canAccept,busy,onSave,onRefresh}:{transfers:IncomingTransfer[];canAccept:boolean;busy:boolean;onSave:Save;onRefresh:()=>void}){
 const [preview,setPreview]=useState('');
 return <Card><Title>Входящие передачи</Title>
  <Button secondary disabled={busy} title="Обновить список" onPress={onRefresh}/>
  {!transfers.length&&<Label>Новых передач нет.</Label>}
  {transfers.map(transfer=><View key={transfer.id} style={{gap:8}}>
   <Row title={transfer.number} sub={transfer.lines.length+' поз. · '+transferSource(transfer.from)} value={preview===transfer.id?'Свернуть':'Посмотреть товары'} onPress={()=>setPreview(preview===transfer.id?'':transfer.id)}/>
   {preview===transfer.id&&<>
    {transfer.lines.map(line=><Row key={line.productId} title={line.name} value={line.qty+' '+(line.unit||'шт.')}/>)}
    {canAccept&&<Button title="Принять товары на склад" disabled={busy} onPress={()=>void onSave({type:'branchTransferAccept',transferId:transfer.id})}/>}
   </>}
  </View>)}
 </Card>;
}
