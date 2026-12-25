import React,{useState} from 'react';
import {ActivityIndicator,KeyboardAvoidingView,Platform,ScrollView,useWindowDimensions,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {SafeAreaView} from 'react-native-safe-area-context';
import {StoreBrand} from './StoreBrand';
import {normalizeLogin,validLogin} from './login';
import {supabase} from './supabase';
import {Button,Card,Field,Icon,Label,Title,useTheme,ThemeSettings} from './ui';

export function AuthScreen(){
 const {C,styles}=useTheme();
 const {width}=useWindowDimensions();
 const [login,setLogin]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function signIn(){
  if(busy)return;
  if(!login.trim()||!password){setError('Введите логин и пароль');return;}
  const normalized=normalizeLogin(login);
  if(!validLogin(normalized)){setError('Введите логин: 3–32 символа, a–z, 0–9, _ . -. Email для входа не используется.');return;}
  setBusy(true);setError('');
  try{const {data,error:e}=await supabase.functions.invoke('store-login',{body:{login:normalized,password}});if(e){let message='Не удалось войти';try{message=(await e.context.json()).error||message;}catch{}throw Error(message);}if(data?.error)throw Error(data.error);if(!data?.access_token||!data?.refresh_token)throw Error('Сервер не вернул данные входа. Повторите позже.');const {error:sessionError}=await supabase.auth.setSession(data);if(sessionError)throw sessionError;}
  catch(e){setError(e instanceof Error?e.message:'Не удалось войти');}
  finally{setBusy(false);}
 }
 return <SafeAreaView style={styles.root}><KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':'height'}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{flexGrow:1,padding:width<480?18:32,justifyContent:'center',alignItems:'center'}}>
  <View style={{width:'100%',maxWidth:480,gap:20}}>
   {Platform.OS!=='web'?<StoreBrand/>:<View style={{flexDirection:'row',alignItems:'center',gap:12}}><View style={{width:44,height:44,borderRadius:10,backgroundColor:C.green,alignItems:'center',justifyContent:'center'}}><Icon name="bag" color={C.onAccent}/></View><View><Text style={[styles.brand,{color:C.ink,fontSize:18}]}>MOBIPART</Text><Label>Рабочее место вашего магазина</Label></View></View>}
   <Card><View style={{gap:8,paddingBottom:8}}><Text style={[styles.h1,{marginTop:0}]}>Вход в магазин</Text><Label>Войдите в свой аккаунт, чтобы продолжить работу.</Label></View><Label>Используйте логин вместо email. Для прежних аккаунтов он указан в разделе «Аккаунт» и списке сотрудников.</Label><Field label="Логин" value={login} onChange={setLogin}/><Field label="Пароль" value={password} onChange={setPassword} secure/><Button title={busy?'Входим…':'Войти в магазин'} disabled={busy} onPress={()=>void signIn()}/>{busy&&<ActivityIndicator color={C.green}/>} {!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}</Card>
   <ThemeSettings/><Label>Забыли пароль? Администратор может задать новый в разделе «Сотрудники». Владелец восстанавливает доступ через панель Supabase Auth.</Label>
   <Label>Данные синхронизируются с облаком. Права и доступ к закупочным ценам зависят от роли аккаунта.</Label>
  </View>
 </ScrollView></KeyboardAvoidingView></SafeAreaView>;
}
