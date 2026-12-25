import React,{useEffect,useState} from 'react';
import {Alert,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {supabase} from './supabase';
import {selectedBranchId,oshBranchId,branchMode} from './branchSelection';
import {errorText,refreshContext} from './repository';
import {Button,Card,Field,Label,Title,Row,useTheme} from './ui';
import {BackupLocation} from './BackupLocation';
type Staff={id:string;login:string;role:string};
type Backup={id:string;at:string;reason:string};
export function StoreAdmin({mode,onChanged}:{mode:'staff'|'backups';onChanged:()=>void}){
 const {C,styles}=useTheme();
 const [staff,setStaff]=useState<Staff[]>([]),[backups,setBackups]=useState<Backup[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [currentUserId,setCurrentUserId]=useState('');
 const [login,setLogin]=useState(''),[password,setPassword]=useState(''),[admin,setAdmin]=useState(false),[resetId,setResetId]=useState(''),[resetPassword,setResetPassword]=useState('');
 async function action(fn:()=>Promise<void>){if(busy)return;setBusy(true);setError('');try{await fn();}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 async function load(){const {data:session}=await supabase.auth.getSession();setCurrentUserId(session.session?.user.id||'');const {data,error}=await supabase.rpc(mode==='staff'?'store_staff':'store_backup',{p_action:'list'});if(error)throw error;if(mode==='staff')setStaff(data);else setBackups(data);}
 useEffect(()=>{void action(load);},[mode]);
 async function staffChange(id:string,kind:'role'|'remove',role='CASHIER'){
  await action(async()=>{const {data,error}=await supabase.rpc('store_staff',{p_action:kind,p_user:id,p_role:role});if(error)throw error;setStaff(data);});
 }
 async function addExisting(){await action(async()=>{
  const {data,error}=await supabase.rpc('store_staff_add_login',{p_login:login.trim().toLowerCase(),p_role:admin?'MANAGER':'CASHIER'});if(error)throw error;
  setStaff(data);setLogin('');setPassword('');Alert.alert('Доступ добавлен','Сотрудник войдёт со своим существующим паролем.');
 });}
 async function create(){if(password.length<4||password.length>16){setError('Пароль должен содержать от 4 до 16 символов');return;}await action(async()=>{
  const {data,error}=await supabase.functions.invoke('store-staff',{headers:{'x-mobipart-branch':selectedBranchId()||''},body:{action:'create',login,password,role:admin?'MANAGER':'CASHIER'}});
  if(error){let message='Не удалось создать пользователя';try{message=(await error.context.json()).error||message;}catch{}throw Error(message);}if(data.error)throw Error(data.error);
  setStaff(data.staff);setLogin('');setPassword('');Alert.alert('Сотрудник добавлен','Передайте ему логин и пароль лично.');
 });}
 async function restore(id:string){await action(async()=>{const c=await refreshContext();const {data,error}=await supabase.rpc('store_backup',{p_action:'restore',p_id:id,p_expected:c.updatedAt});if(error)throw error;setBackups(data);onChanged();});}
 if(mode==='staff'&&branchMode==='combined'&&selectedBranchId()===oshBranchId)return <Card><Title>Сотрудники филиала Ош</Title><Label>Доступ сотрудников к отдельной базе пока настраивается.</Label></Card>;
 const org=selectedBranchId();
 return <View style={{gap:16,width:'100%',maxWidth:740}}>{!!error&&<Text style={styles.error}>{error}</Text>}{mode==='staff'?<>
 <Card><Title>Новый сотрудник</Title><Field label="Логин · 3–32 символа, a–z, 0–9, _ . -" value={login} onChange={setLogin}/><Field label="Пароль · 4–16 символов" value={password} onChange={setPassword} secure maxLength={16}/><View style={styles.actions}><Button secondary={admin} title="Пользователь" onPress={()=>setAdmin(false)}/><Button secondary={!admin} title="Администратор" onPress={()=>setAdmin(true)}/></View><Button disabled={busy} title="Создать сотрудника" onPress={()=>void create()}/><Button disabled={busy} secondary title="Добавить существующего по логину" onPress={()=>void addExisting()}/><Label>Если аккаунт уже зарегистрирован или его доступ ранее удалён, добавьте его по логину. Пароль сохранится.</Label></Card>
 {staff.map(p=><Card key={p.id}><Row title={p.login} sub={p.role==='OWNER'?'Владелец':p.role==='MANAGER'?'Администратор':'Пользователь'}/>{p.id===currentUserId&&<Label>Ваш аккаунт</Label>}{p.role!=='OWNER'&&p.id!==currentUserId&&<><Button disabled={busy} secondary title={p.role==='MANAGER'?'Сделать пользователем':'Сделать администратором'} onPress={()=>Alert.alert('Изменить права?',p.login,[{text:'Отмена'},{text:'Изменить',onPress:()=>void staffChange(p.id,'role',p.role==='MANAGER'?'CASHIER':'MANAGER')}])}/><Button disabled={busy} secondary title="Задать новый пароль" onPress={()=>{setResetId(p.id);setResetPassword('');}}/>{resetId===p.id&&<><Field label="Новый пароль сотрудника · 4–16 символов" value={resetPassword} onChange={setResetPassword} secure maxLength={16}/><Button disabled={busy} title="Сохранить пароль" onPress={()=>void action(async()=>{if(resetPassword.length<4||resetPassword.length>16)throw Error('Пароль должен содержать от 4 до 16 символов');const {data,error}=await supabase.functions.invoke('store-staff',{headers:{'x-mobipart-branch':selectedBranchId()||''},body:{action:'password',userId:p.id,password:resetPassword}});if(error){let m='Не удалось изменить пароль';try{m=(await error.context.json()).error||m;}catch{}throw Error(m);}if(data.error)throw Error(data.error);setResetId('');setResetPassword('');Alert.alert('Пароль изменён');})}/></>}<Button disabled={busy} secondary title="Удалить доступ к магазину" onPress={()=>Alert.alert('Отключить сотрудника?',`${p.login} потеряет доступ к данным и операциям. История работы сохранится.`,[{text:'Отмена'},{text:'Отключить',style:'destructive',onPress:()=>void staffChange(p.id,'remove')}])}/></>}</Card>)}
 </>:<>{org&&<BackupLocation key={org} org={org}/>}<Card><Title>Облачные резервные копии</Title><Label>Автоматическая копия создаётся перед первой операцией каждого часа. Восстановление заменит товары, долги и операции выбранной копией. Текущее состояние тоже будет сохранено.</Label><Button disabled={busy} title="Создать копию сейчас" onPress={()=>void action(async()=>{const {data,error}=await supabase.rpc('store_backup',{p_action:'create'});if(error)throw error;setBackups(data);})}/></Card>{backups.map(b=><Card key={b.id}><Title>{new Date(b.at).toLocaleString('ru-RU')}</Title><Label>{b.reason==='manual'?'Ручная копия':b.reason==='before_restore'?'Перед восстановлением':b.reason==='before_operational_reset'?'Перед сбросом учёта':'Автоматическая копия'}</Label><Button disabled={busy} secondary title="Восстановить эту копию" onPress={()=>Alert.alert('Восстановить магазин?',`Операции после ${new Date(b.at).toLocaleString('ru-RU')} исчезнут из текущего учёта. Перед продолжением остановите продажи на всех телефонах.`,[{text:'Отмена'},{text:'Восстановить',style:'destructive',onPress:()=>void restore(b.id)}])}/></Card>)}</> }</View>;
}
