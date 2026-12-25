import React,{useEffect,useState} from 'react';
import {Alert,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {supabase} from './supabase';
import {errorText} from './repository';
import {Button,Card,Field,Label,Title,Row,useTheme} from './ui';
export function WhatsAppSettings(){
 const {C,styles}=useTheme();
 const [config,setConfig]=useState({phoneId:'',template:'store_debt_reminder',language:'ru',apiVersion:'',token:'',enabled:false});
 const [jobs,setJobs]=useState<{id:string;debt_id:string;day:string;status:string;error_code:string}[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[configured,setConfigured]=useState(false);
 async function run(save=false){setBusy(true);setError('');try{
  const {data,error}=await supabase.rpc('store_whatsapp_settings',save?{p_config:config}:{});if(error)throw error;
  setConfigured(data.configured);setConfig(c=>({...c,phoneId:data.phoneId||'',template:data.template||c.template,language:data.language||c.language,apiVersion:data.apiVersion||c.apiVersion,enabled:data.enabled,token:''}));setJobs(data.jobs||[]);
  if(save)Alert.alert('Настройки сохранены',data.enabled?'Бот будет проверять долги каждые 15 минут с 09:00 до 18:00 по времени магазина.':'Автоматическая отправка отключена.');
 }catch(e){setError(errorText(e));}finally{setBusy(false);}}
 useEffect(()=>{void run();},[]);
 return <View style={{gap:16,width:'100%',maxWidth:740}}><Card><Title>WhatsApp · {configured?config.enabled?'включён':'выключен':'не подключён'}</Title><Label>Подключите свой номер WhatsApp Business через Meta. Нужны постоянный токен, Phone Number ID и одобренный шаблон с 4 полями: имя, магазин, сумма долга, дата оплаты.</Label>
 {(['phoneId','template','language','apiVersion','token'] as const).map(k=><Field key={k} label={{phoneId:'Phone Number ID',template:'Название шаблона Meta',language:'Язык шаблона',apiVersion:'Версия API из Meta, например v26.0',token:configured?'Новый токен (пусто — оставить прежний)':'Токен доступа Meta'}[k]} value={config[k]} secure={k==='token'} onChange={v=>setConfig(c=>({...c,[k]:v}))}/>)}
 <Button secondary title={config.enabled?'Автоотправка: включена':'Автоотправка: выключена'} onPress={()=>setConfig(c=>({...c,enabled:!c.enabled}))}/><Label>Сообщения получают только контакты с отмеченным согласием. Не чаще одного напоминания по каждому долгу в день. Meta может взимать плату по вашему тарифу.</Label><Button disabled={busy} title="Сохранить настройки" onPress={()=>Alert.alert('Сохранить настройки WhatsApp?',config.enabled?'Разрешить автоматическую отправку напоминаний клиентам, давшим согласие?':'Автоматическая отправка будет выключена.',[{text:'Отмена'},{text:'Сохранить',onPress:()=>void run(true)}])}/>{!!error&&<Text style={styles.error}>{error}</Text>}</Card><Card><Title>Журнал отправки</Title><Button disabled={busy} secondary title="Обновить статусы" onPress={()=>void run()}/>{!jobs.length&&<Label>Отправок пока нет.</Label>}{jobs.map(j=><Row key={j.id} title={j.day} sub={j.debt_id+(j.error_code?' · код '+j.error_code:'')} value={{accepted:'Принято Meta',failed:'Ошибка',unknown:'Проверить у Meta',sending:'Отправляется'}[j.status]||j.status}/>)}<Label>«Принято Meta» означает принятие запроса, а не подтверждение доставки. После неопределённого результата бот не дублирует сообщение в этот день.</Label></Card></View>;
}
