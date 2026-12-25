import React,{useState} from 'react';
import {Alert} from 'react-native';
import {Text} from './InterfaceTypography';
import {supabase} from './supabase';
import {Button,Card,Field,Title,useTheme} from './ui';
export function PasswordSettings(){
 const {C,styles}=useTheme();
 const [old,setOld]=useState(''),[password,setPassword]=useState(''),[repeat,setRepeat]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function save(){if(password.length<4||password.length>16){setError('Новый пароль должен содержать от 4 до 16 символов');return;}if(password!==repeat){setError('Пароли не совпадают');return;}setBusy(true);setError('');try{
  const {data,error}=await supabase.functions.invoke('store-staff',{body:{action:'self',oldPassword:old,password}});
  if(error){let m='Не удалось изменить пароль';try{m=(await error.context.json()).error||m;}catch{}throw Error(m);}if(data.error)throw Error(data.error);
  setOld('');setPassword('');setRepeat('');Alert.alert('Пароль изменён','Для следующего входа используйте новый пароль.');
 }catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}}
 return <Card><Title>Мой пароль</Title><Field label="Текущий пароль" value={old} onChange={setOld} secure/><Field label="Новый пароль · 4–16 символов" value={password} onChange={setPassword} secure maxLength={16}/><Field label="Повторите новый пароль" value={repeat} onChange={setRepeat} secure maxLength={16}/>{!!error&&<Text style={styles.error}>{error}</Text>}<Button disabled={busy} title="Изменить пароль" onPress={()=>void save()}/></Card>;
}
