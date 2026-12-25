import React,{useEffect,useMemo,useState} from 'react';
import {Alert,Modal,Platform,Pressable,ScrollView,TextInput,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {day,money,transferPriceLabel,type Command,type Product,type Store,type Supplier} from './domain';
import {DateTimeField} from './DateTimeField';
import {useCurrencyDisplay} from './CurrencyDisplay';
import {ActionMenu,Button,Card,Field,Label,Row,Title,useTheme} from './ui';
import {karaBranchId} from './branchSelection';
import {ProductPhoto} from './ProductPhoto';
import {listStagedTransferPhotos,loadTransferProductOptions,stagedTransferPhoto,transferAmount,transferSource,transferTermsLabel,type IncomingTransfer,type TransferProductOptions} from './branchTransfers';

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

export function IncomingTransfersPanel({transfers,products,canAccept,busy,onSave,onRefresh,accepted,onClose}:{transfers:IncomingTransfer[];products:Product[];canAccept:boolean;busy:boolean;onSave:Save;onRefresh:()=>void;accepted?:IncomingTransfer;onClose?:()=>void}){
 const [preview,setPreview]=useState('');
 const [submitting,setSubmitting]=useState(false),[error,setError]=useState('');
 const [restoring,setRestoring]=useState('');
 const [priceEdits,setPriceEdits]=useState<Record<string,Partial<Record<'price'|'dealerPrice',string>>>>({});
 const {C,styles}=useTheme();
 const {format}=useCurrencyDisplay();
 const transfer=accepted??transfers.find(row=>row.id===preview);
 const close=()=>{if(accepted)onClose?.();else setPreview('');};
 const productById=useMemo(()=>new Map(products.map(product=>[product.id,product])),[products]);
 const [matchState,setMatchState]=useState<{id:string;options?:TransferProductOptions;failed?:boolean}>();
 const [matchRevision,setMatchRevision]=useState(0);
 const matchOptions=transfer&&matchState?.id===transfer.id?matchState.options:undefined;
 const matchFailed=transfer&&matchState?.id===transfer.id&&matchState.failed;
 const needsMatchCheck=!!transfer&&canAccept&&!accepted&&!transfer.returnNumber;
 function receiptProduct(id:string){
  return productById.get(matchOptions?.[id]?.targetId??id);
 }
 const hasArchived=transfer?.lines.some(line=>receiptProduct(line.productId)?.archived);
 const canEditPrices=canAccept&&transfer?.from===karaBranchId;
 const total=transfer&&transferAmount(transfer.lines);
 const transferId=transfer?.id;
 const [photoSlots,setPhotoSlots]=useState<{id:string;positions:number[]}>();
 const [shownPhoto,setShownPhoto]=useState<{id:string;position:number;uri?:string;failed?:boolean}>();
 useEffect(()=>{
  if(!transferId||!canAccept)return;
  let active=true;
  void listStagedTransferPhotos(transferId).then(positions=>{
   if(active)setPhotoSlots({id:transferId,positions});
  }).catch(()=>{});
  return ()=>{active=false;};
 },[transferId,canAccept]);

 useEffect(()=>{
  if(!transferId||!needsMatchCheck)return;
  let active=true;
  setMatchState({id:transferId});
  void loadTransferProductOptions(transferId).then(options=>{
   if(active)setMatchState({id:transferId,options});
  }).catch(()=>{if(active)setMatchState({id:transferId,failed:true});});
  return ()=>{active=false;};
 },[transferId,needsMatchCheck,matchRevision]);

 async function showPhoto(id:string,position:number){
  setShownPhoto({id,position});
  try{
   const uri=await stagedTransferPhoto(id,position);
   setShownPhoto(current=>current?.id===id&&current.position===position?{id,position,uri}:current);
  }catch{
   setShownPhoto(current=>current?.id===id&&current.position===position?{id,position,failed:true}:current);
  }
 }

 async function accept(recoverPhotos=false){
  if(!transfer||submitting||busy||restoring||hasArchived||!canAccept||needsMatchCheck&&!matchOptions)return;
  setSubmitting(true);setError('');
  try{
   const catalogPrices=canEditPrices&&!recoverPhotos?transfer.lines.flatMap(line=>{
    const edit=priceEdits[line.productId];
    const price=edit?.price?.trim(),dealerPrice=edit?.dealerPrice?.trim();
    try{
     return price||dealerPrice?[{productId:line.productId,...(price?{price:money(price)}:{}),...(dealerPrice?{dealerPrice:money(dealerPrice)}:{})}]:[];
    }catch{throw Error(line.name+': укажите цену в сомах, максимум два знака после запятой.');}
   }):[];
   if(accepted&&!recoverPhotos&&!catalogPrices.length){close();return;}
   if(await onSave({type:accepted?'branchTransferRestoreDetails':'branchTransferAccept',transferId:transfer.id,...(recoverPhotos?{restorePhotos:true}:{}),...(catalogPrices.length?{catalogPrices}:{})}))close();
   else setError('Не удалось сохранить передачу. Проверьте сообщение и повторите.');
  }catch(e){setError(e instanceof Error?e.message:String(e));}
  finally{setSubmitting(false);}
 }

 async function restore(product:Product){
  if(busy||submitting||restoring||!canAccept)return;
  setRestoring(product.id);setError('');
  try{
   if(await onSave({type:'productArchive',productId:product.id,archived:false}))setMatchRevision(value=>value+1);
   else setError('Не удалось восстановить карточку '+product.name+'.');
  }catch(e){setError(e instanceof Error?e.message:String(e));}
  finally{setRestoring('');}
 }

 return <>{!accepted&&<Card><Title>Входящие передачи</Title>
  <Button secondary disabled={busy} title="Обновить список" onPress={onRefresh}/>
  {!transfers.length&&<Label>Новых передач нет.</Label>}
  {transfers.map(row=><View key={row.id} style={{gap:6}}>
   <Row title={row.number} sub={row.lines.length+' поз. · '+transferSource(row.from)+' · '+(row.goodsPaid!=null?'Расчёт товаром':transferTermsLabel(row.onCredit))}/>
   <Button secondary title={'Предпросмотр · '+row.number} onPress={()=>{setError('');setPriceEdits({});setPreview(row.id);}}/>
  </View>)}
  </Card>}
  {transfer&&<Modal visible animationType="fade" onRequestClose={()=>{if(!submitting)close();}}>
   <View style={{flex:1,backgroundColor:C.bg,paddingTop:12,paddingBottom:8}}>
    <View style={{flex:1,width:'100%',maxWidth:920,alignSelf:'center'}}>
     <View style={{flexDirection:'row',gap:10,paddingHorizontal:16,paddingVertical:8,justifyContent:'space-between',alignItems:'center'}}>
      <View style={{flexShrink:1}}><Title>{accepted?'Принятая передача':'Предпросмотр приёмки'}</Title><Label>{transfer.number} · {transferSource(transfer.from)}</Label>{transfer.returnNumber&&<Label>Возврат по передаче {transfer.returnNumber}</Label>}</View>

      <Pressable accessibilityRole="button" accessibilityLabel="Закрыть предпросмотр" disabled={submitting} onPress={close} style={{width:44,height:44,alignItems:"center",justifyContent:"center"}}><Text style={{fontSize:24,color:C.muted}}>×</Text></Pressable>
     </View>
     <ScrollView style={{flex:1}} keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingHorizontal:12,paddingBottom:10}}>
      <View style={{gap:10}}>{transfer.lines.map((line,index)=>{
       const product=receiptProduct(line.productId);
       const archived=product?.archived?product:undefined;
       const edit=priceEdits[line.productId];
       const selectedPhoto=shownPhoto?.id===transfer.id&&shownPhoto.position===index+1?shownPhoto:undefined;
       const hasStagedPhoto=photoSlots?.id===transfer.id&&photoSlots.positions.includes(index+1);
       const photo=selectedPhoto?.uri??product?.photoUri;
       const expired=archived?.archivedAt&&Date.now()-Date.parse(archived.archivedAt)>=30*86400000;
       return <View key={line.productId} style={styles.documentLine}>
        <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
         {photo&&<ProductPhoto uri={photo} name={line.name} size={64} fit="contain"/>}
         <View style={{flex:1,minWidth:0,gap:2}}>
          <Text style={styles.bold}>{line.name}</Text>
          <Label>{canEditPrices?'Закупочная: ':line.transferUnitPrice===undefined?'':transferPriceLabel(line.transferPriceTier)+': '}{line.transferUnitPrice===undefined?'по документу':format(line.transferUnitPrice)+' за ед.'}</Label>
         </View>
         <Text style={[styles.bold,{color:C.green}]}>{line.qty} {line.unit||'шт.'}</Text>
        </View>
        {hasStagedPhoto&&!product?.photoUri&&!selectedPhoto?.uri&&<Button secondary title={selectedPhoto&&!selectedPhoto.failed?'Загружаем фото…':'Фото · '+line.name}
         disabled={!!selectedPhoto&&!selectedPhoto.failed} onPress={()=>void showPhoto(transfer.id,index+1)}/>}
        {selectedPhoto?.failed&&<Label>Фото не загрузилось. Нажмите ещё раз.</Label>}
        {canEditPrices&&<View style={{flexDirection:'row',gap:8}}>
         {([['price','Оптовая'],['dealerPrice','Дилерская']] as const).map(([key,label])=>
          <View key={key} style={{flex:1,minWidth:0,gap:3}}>
           <Label>{label}, сом</Label>
           <TextInput accessibilityLabel={label+' цена, сом · '+line.name} keyboardType="decimal-pad" editable={!busy&&!submitting}
            style={[styles.input,{minHeight:38,paddingHorizontal:8,paddingVertical:4,fontSize:16}]}
            value={edit?.[key]??(product?String((product[key]??0)/100):'')}
            onChangeText={value=>setPriceEdits(current=>({...current,[line.productId]:{...current[line.productId],[key]:value}}))}/>
          </View>)}
        </View>}
        {archived&&<>
         <Label>Карточка в корзине каталога · {archived.article?archived.article+' · ':''}Остаток {archived.stock} {archived.unit||'шт.'}</Label>
         {expired?<Label>Срок восстановления карточки истёк.</Label>:canAccept&&
          <Button secondary title={restoring===archived.id?'Восстанавливаем…':'Восстановить карточку '+archived.name}
           disabled={busy||submitting||!!restoring} onPress={()=>void restore(archived)}/>}
        </>}
       </View>;
      })}</View>
     </ScrollView>
     <View style={styles.formFooter}>
      {transfer.goodsPaid!=null?<Row title="В погашение долга Оша" value={format(transfer.goodsPaid)}/>:
       <Label>{transfer.onCredit?'В долг · начислится при приёмке':transferTermsLabel(false)}</Label>}
      {!!transfer.goodsCredit&&<Row title="Долг Кара-Суу перед Ошем" value={format(transfer.goodsCredit)}/>}
      <View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:8}}><Text style={styles.bold}>Итого</Text><Text style={[styles.bold,{color:C.green}]}>{total===undefined?'Нет всех цен':format(total)}</Text></View>
      {!!error&&<Label>{error}</Label>}
      {needsMatchCheck&&!matchOptions&&<>
       <Label>{matchFailed?'Не удалось проверить карточки для приёмки.':'Проверяем карточки товаров…'}</Label>
       {matchFailed&&
        <Button secondary title="Обновить карточки" disabled={busy||submitting} onPress={()=>{onRefresh();setMatchRevision(value=>value+1);}}/>}
      </>}
      {hasArchived&&<Label>Восстановите карточки из корзины, чтобы принять передачу.</Label>}
      {accepted&&canAccept&&<Button secondary title="Восстановить фото" disabled={busy||submitting} onPress={()=>void accept(true)}/>}
      {canAccept&&(!accepted||canEditPrices)&&<Button title={submitting?'Сохраняем…':accepted?'Сохранить цены':'Принять товары на склад'} disabled={busy||submitting||!!restoring||!!hasArchived||needsMatchCheck&&!matchOptions} onPress={()=>void accept()}/>}
     </View>
    </View>
   </View>
  </Modal>}
 </>;
}
