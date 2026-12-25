import React,{useEffect,useState} from 'react';
import {View} from 'react-native';
import {Text} from './InterfaceTypography';
import {backupPermission,browserBackupSupported,chooseBackupFolder,readBackupFolder,writeBrowserBackup,type BackupFolder} from './browserBackup';
import {errorText,refreshContext} from './repository';
import {exportData} from './export';
import {Button,Card,Label,Title,useTheme} from './ui';

export function BackupLocation({org}:{org:string}){
 const {styles}=useTheme();
 const desktop=typeof window!=='undefined'?window.storeDesktop:undefined;
 const browser=!desktop&&browserBackupSupported();
 const [nativeStatus,setNativeStatus]=useState<{path:string|null;error:string|null;at:string|null}>();
 const [folder,setFolder]=useState<BackupFolder>();
 const [permission,setPermission]=useState<PermissionState>('prompt');
 const [busy,setBusy]=useState(false),[error,setError]=useState('');

 async function refreshFolder(){
  if(desktop){setNativeStatus(await desktop.backupStatus(org));return;}
  if(!browser)return;
  const saved=await readBackupFolder(org);
  setFolder(saved);setPermission(saved?await backupPermission(saved):'prompt');
 }
 useEffect(()=>{void refreshFolder().catch(e=>setError(errorText(e)));},[org,browser,desktop]);

 async function action(run:()=>Promise<void>){
  if(busy)return;
  setBusy(true);setError('');
  try{await run();}
  catch(e){setError(errorText(e));}
  finally{
   try{await refreshFolder();}catch(e){setError(errorText(e));}
   setBusy(false);
  }
 }
 async function saveNow(download=false){
  const c=await refreshContext();
  if(c.role!=='admin'||!c.payload||c.orgId!==org)throw Error('Откройте настройки нужного филиала.');
  if(download){await exportData(c.payload,'json');return;}
  if(desktop){await desktop.backupWrite(org,c.payload);return;}
  await writeBrowserBackup(org,c.payload,c.updatedAt,true);
 }
 function choose(){
  void action(async()=>{
   const selected=desktop?await desktop.backupChoose(org):await chooseBackupFolder(org);
   if(selected)await saveNow();
  });
 }
 function renew(){
  if(!folder)return;
  void action(async()=>{
   if(await backupPermission(folder,true)!=='granted')throw Error('Разрешите браузеру запись в эту папку.');
   await saveNow();
  });
 }
 const path=nativeStatus?.path??folder?.handle.name;
 const at=nativeStatus?.at??folder?.at;
 return <Card>
  <Title>Папка резервных копий</Title>
  {(desktop||browser)?<>
   <Label>{path?'Папка: '+path:'Папка ещё не выбрана.'}</Label>
   <Label>{desktop?'Копии записываются при синхронизации администратора. Путь запоминается для этого филиала.':'Папка запоминается в этом браузере для этого филиала. При синхронизации обновляется JSON-копия за текущий день.'}</Label>
   {path&&<Label>Подпапка CRM-backup-{org}</Label>}
   {at&&<Label>Последняя копия: {new Date(at).toLocaleString('ru-RU')}</Label>}
   {browser&&folder&&permission!=='granted'&&<Label>Папка сохранена. Разрешите запись, чтобы продолжить копирование.</Label>}
   <View style={styles.actions}>
    <Button disabled={busy} title={path?'Сменить папку':'Выбрать папку'} onPress={choose}/>
    {browser&&folder&&permission!=='granted'?<Button secondary disabled={busy} title="Разрешить запись" onPress={renew}/>:
     path&&<Button secondary disabled={busy} title="Сохранить копию сейчас" onPress={()=>void action(()=>saveNow())}/>}
    {desktop&&path&&<Button secondary disabled={busy} title="Выгрузить последнюю копию в JSON" onPress={()=>void action(async()=>{await desktop.backupExport(org);})}/>}
   </View>
  </>:<Label>Выбор папки доступен в Windows-приложении и в Chrome или Edge на компьютере. Здесь можно скачать копию JSON.</Label>}
  {!!(error||nativeStatus?.error)&&<Text style={styles.error}>{error||nativeStatus?.error}</Text>}
  <Button secondary disabled={busy} title="Скачать данные JSON" onPress={()=>void action(()=>saveNow(true))}/>
 </Card>;
}
