import React,{useState} from 'react';
import {Modal,Pressable,ScrollView,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {type Store} from './domain';
import {Button,Card,Icon,Label,Title,useTheme} from './ui';

type Draft=NonNullable<Store['drafts']>[number];
export function DraftsButton({store,busy,desktop,onOpen,onDelete}:{store:Store;busy:boolean;desktop:boolean;onOpen:(draft:Draft)=>boolean;onDelete:(draft:Draft)=>void}){
 const {C,styles}=useTheme();
 const [visible,setVisible]=useState(false);
 const drafts=(store.drafts||[]).filter(d=>Date.parse(d.expiresAt)>Date.now());
 const close=()=>{if(!busy)setVisible(false);};
 return <>
  <Pressable accessibilityRole="button" accessibilityLabel={`Открыть черновики · ${drafts.length}`} accessibilityHint="Черновики оплат и чеков" onPress={()=>setVisible(true)} style={styles.avatar}>
   <Icon name="draft" color={C.ink}/>
   {drafts.length>0&&<View style={{position:'absolute',top:3,right:3,minWidth:18,height:18,borderRadius:9,backgroundColor:C.green,alignItems:'center',justifyContent:'center',paddingHorizontal:3}}><Text style={{color:C.onAccent,fontSize:10,fontWeight:'700'}}>{drafts.length>99?'99+':drafts.length}</Text></View>}
  </Pressable>
  <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
   <SafeAreaProvider><SafeAreaView edges={['top','bottom','left','right']} style={{flex:1,backgroundColor:C.scrim,justifyContent:desktop?'center':'flex-end',padding:desktop?24:12}}>
    <Pressable accessibilityRole="button" accessibilityLabel="Закрыть черновики" disabled={busy} onPress={close} style={{position:'absolute',top:0,right:0,bottom:0,left:0}}/>
    <View accessibilityViewIsModal style={{width:'100%',maxWidth:640,alignSelf:'center',maxHeight:'85%',backgroundColor:C.bg,borderRadius:20,overflow:'hidden',flexShrink:1}}>
     <View style={styles.header}><View style={{flex:1}}><Title>Черновики</Title><Label>Оплаты и чеки · {drafts.length}</Label></View><Pressable accessibilityRole="button" accessibilityLabel="Закрыть черновики" disabled={busy} onPress={close} style={styles.avatar}><Icon name="close" color={C.muted}/></Pressable></View>
     <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Label>Хранятся 30 дней. Удаление черновика не меняет деньги, долги и склад.</Label>
      {drafts.map(d=><Card key={d.id}><Title>{d.kind==='payment'?'Черновик оплаты':'Черновик чека'}</Title><Label>{d.values.customerName||store.contacts.find(c=>c.id===d.values.contactId)?.name||'Без покупателя'} · {d.authorLogin} · до {new Date(d.expiresAt).toLocaleDateString('ru-RU')}</Label><Button disabled={busy} title="Открыть черновик" onPress={()=>{if(onOpen(d))setVisible(false);}}/><Button secondary disabled={busy} title="Удалить черновик" onPress={()=>onDelete(d)}/></Card>)}
      {!drafts.length&&<Card><Title>Черновиков пока нет</Title><Label>Сохраните оплату или чек как черновик при оформлении продажи.</Label></Card>}
     </ScrollView>
    </View>
   </SafeAreaView></SafeAreaProvider>
  </Modal>
 </>;
}
