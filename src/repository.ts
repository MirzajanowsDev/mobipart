import * as SQLite from 'expo-sqlite';
import {File} from 'expo-file-system';
import {Platform} from 'react-native';
import {randomUUID} from 'expo-crypto';
import {type Activity,type Store,type Command} from './domain';
import {supabase} from './supabase';
import {reuseStore} from './syncState';
import {sealSnapshot,openSnapshot} from './cacheCipher';
import {clearPhotoCache} from './photoCache';
import {jpegDataBytes} from './photoBytes';
import {selectedBranchId} from './branchSelection';
export type AccessRole='admin'|'user';
export type CloudContext={orgId:string;role:AccessRole;payload:Store|null;updatedAt:string|null;activity?:Activity[]};
let database:SQLite.SQLiteDatabase|undefined,current:CloudContext|undefined;
let databaseOpening:Promise<SQLite.SQLiteDatabase>|undefined;
let currentUser:string|undefined;
let queue:Promise<unknown>=Promise.resolve();
let offline=false,lastSync='';
const refreshing=new Map<string,Promise<CloudContext>>();
let cacheGeneration=0;
export const connection=()=>({offline,lastSync});
function backupConfirmed(c:CloudContext){
 if(Platform.OS!=='web'||!c.payload||c.role!=='admin'||typeof window==='undefined'||typeof window.storeDesktop?.backupWrite!=='function')return;
 void window.storeDesktop.backupWrite(c.orgId,c.payload).catch(()=>window.storeDesktop?.notify('Ошибка резервного копирования','Проверьте папку в разделе «Резервные копии».'));
}
async function db(){
 if(database)return database;
 if(!databaseOpening)databaseOpening=(async()=>{
  const opened=await SQLite.openDatabaseAsync('mobipart-v1.db');
  try{await opened.execAsync('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS cache(user TEXT PRIMARY KEY, body TEXT NOT NULL, at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS sync_cache(user TEXT PRIMARY KEY, body TEXT NOT NULL, at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS pending(user TEXT NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(user,id));');database=opened;return opened;}
  catch(e){try{await opened.closeAsync();}catch{}throw e;}
 })().finally(()=>{databaseOpening=undefined;});
 return databaseOpening;
}
async function userId(){const {data}=await supabase.auth.getSession();if(!data.session)throw Error('Войдите в аккаунт');return data.session.user.id;}
export function errorText(e:unknown){
 const raw=(e as {message?:string})?.message||String(e);
 const map:Record<string,string>={DUPLICATE_PRODUCT_ARTICLE:'Сервер пока отклоняет повторяющийся артикул.',STALE_CATEGORIES:'Категории изменились на другом устройстве. Обновите данные и повторите.',INVALID_CATEGORIES:'Проверьте названия и список категорий.',SALE_PRICE_TOO_LOW:'Цена ниже текущей каталожной. Обновите товары и укажите новую цену.',SALE_PRICE_DISCOUNT:'Для позиции с повышенной ценой скидка не применяется.',INVALID_SUPPLIER:'Выберите поставщика или проверьте его название и телефон.',SUPPLIER_HAS_DEBT:'Сначала погасите долги перед поставщиком.',SUPPLIER_EXISTS:'Поставщик с таким названием уже есть.',RETURN_CONTACT_MISMATCH:'Этот контакт не связан с исходной продажей.',TRANSFER_UNAVAILABLE:'Передача уже принята или недоступна. Обновите список.',TRANSFER_UNIT_MISMATCH:'Единица измерения товара в принимающем филиале отличается. Проверьте карточку товара.',TRANSFER_PRODUCT_AMBIGUOUS:'В принимающем филиале найдено несколько товаров с этим кодом. Уточните коды перед приёмкой.',TRANSFER_NOT_CONFIGURED:'Передачи между филиалами ещё не подключены.',INVALID_ARTICLE:'Артикул: не больше 100 символов.',INVALID_STORE_NAME:'Введите название магазина до 80 символов.',STALE_STORE_NAME:'Название изменилось на другом устройстве. Обновите данные и повторите.',INVALID_RECEIPT_DETAILS:'Проверьте адрес и Instagram.',STALE_RECEIPT_DETAILS:'Реквизиты изменились на другом устройстве. Обновите данные и повторите.',SALE_HAS_RETURNS:'После возврата нельзя изменять исходную продажу или её оплаты.',INVALID_RETURN:'Выберите товары и корректное количество для возврата.',RETURN_EXCEEDS_SALE:'Это количество уже возвращено или превышает проданное.',EXPENSE_NOT_FOUND:'Расход не найден. Обновите данные.',INVALID_EXPENSE:'Проверьте сумму, комментарий и дату расхода.',INVALID_DATE:'Укажите корректную дату.',INVALID_DRAFT:'Проверьте данные черновика.',DRAFT_EXPIRED:'Черновик удалён или срок хранения 30 дней истёк.',DRAFT_LIMIT:'Можно сохранить не больше 200 черновиков.',INVALID_LOGIN:'Логин: 3–32 символа, a–z, 0–9, _ . -',LOGIN_NOT_FOUND:'Аккаунт с таким логином не найден.',CONTACT_HAS_DEBT:'Сначала погасите все долги контакта.',INVALID_CONTACT:'Проверьте имя и телефон контакта.',CONTACT_CHANGED:'Контакт изменился. Откройте его заново.',ALREADY_MEMBER:'Этот пользователь уже имеет доступ к магазину. Для изменения прав используйте его карточку.',EMAIL_NOT_FOUND:'Аккаунт с таким email не найден. Создайте нового сотрудника.',INVALID_EMAIL:'Проверьте email сотрудника.',DOCUMENT_HAS_PAYMENTS:'Сначала отмените погашения этой продажи в истории контакта.',USE_DOCUMENT:'Сумму и состав долга по продаже меняйте через документ.',DEBT_NOT_FOUND:'Долг не найден. Обновите данные.',PAYMENT_NOT_FOUND:'Платёж уже отменён или не найден.',DOCUMENT_NOT_FOUND:'Документ не найден.',CONTACT_NOT_FOUND:'Выбранный контакт не найден.',CONTACT_REQUIRED:'Выберите контакт или укажите имя.',INVALID_PAYMENT_METHOD:'Выберите наличные или перевод.',INSUFFICIENT_STOCK:'Недостаточно товара на складе. Обновите корзину.',OVERPAYMENT:'Оплата превышает остаток долга или сумму продажи.',ADMIN_REQUIRED:'Это действие доступно только администратору.',MEMBERSHIP_REQUIRED:'Доступ к магазину отключён. Обратитесь к администратору.',PRODUCT_CHANGED:'Товар изменился на другом телефоне. Закройте форму и откройте редактирование заново.',PRICE_CHANGED:'Цена товара изменилась. Обновите корзину перед оплатой.',STALE_STATE:'Данные изменились. Обновите экран.',OPERATION_ID_CONFLICT:'Этот номер операции уже использован. Откройте форму заново.',DUPLICATE_CODE:'Этот код товара уже используется.',INVALID_NUMBER:'Проверьте сумму и количество.',INVALID_QUANTITY:'Проверьте количество товара.',INVALID_DISCOUNT_PERCENT:'Проверьте процент скидки.',INVALID_DISCOUNT:'Скидка должна быть меньше суммы товаров.',INVALID_DEBT:'Укажите вид долга, сумму и корректную дату.',INVALID_DUE_TIME:'Выберите время в формате ЧЧ:ММ.',TRASH_EXPIRED:'Срок хранения товара в корзине истёк. Его нельзя восстановить.',CONTACT_EXISTS:'Контакт уже есть.',OWNER_PROTECTED:'Нельзя удалить владельца магазина.',INVALID_STAFF_CHANGE:'Нельзя изменить свой доступ или назначить такую роль.'};
 return map[raw]||raw;
}
function checked(value:unknown):CloudContext{
 if(!value||typeof value!=='object')throw Error('Некорректный ответ сервера');
 const c=value as CloudContext;if(typeof c.orgId!=='string'||!Object.prototype.hasOwnProperty.call(c,'payload')||(c.updatedAt!==null&&typeof c.updatedAt!=='string'))throw Error('Некорректный ответ сервера');if(c.role!=='admin'&&c.role!=='user')throw Error('Роль пользователя не назначена');
 if(c.payload&&c.payload.version!==1)throw Error('Неизвестная версия данных');
 if(c.payload&&Array.isArray(c.activity))c.payload.activity=c.activity;return c;
}
async function accept(data:unknown,uid:string){
 if(await userId()!==uid)throw Error('Аккаунт изменился. Откройте магазин заново.');
 const next=checked(data);
 if(next.orgId!==selectedBranchId())throw Error('Филиал изменился. Повторите операцию.');
 if(currentUser===uid&&current?.orgId===next.orgId&&current.role===next.role&&!offline)next.payload=reuseStore(current.payload,next.payload);
 current=next;currentUser=uid;offline=false;lastSync=new Date().toISOString();cacheGeneration++;
 backupConfirmed(next);
 // Full snapshots are encrypted and reused only after the server validates access and revision.
 try{const body=await sealSnapshot(uid,JSON.stringify(next));if(current===next&&currentUser===uid)await(await db()).runAsync('INSERT INTO sync_cache(user,body,at) VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET body=excluded.body,at=excluded.at',uid,body,lastSync);}catch{/* Persistent cache failure must not invalidate a successful operation. */}
 // Offline view never retains purchase prices, privileged history or admin role.
 const safe:CloudContext=JSON.parse(JSON.stringify(next));safe.role='user';
 if(safe.payload){delete safe.payload.suppliers;safe.payload.movements=safe.payload.movements.filter(m=>m.kind!=='purchase');for(const p of safe.payload.products){p.cost=0;delete p.receivedCost;}for(const m of safe.payload.movements){m.cogs=0;for(const l of m.lines||[])l.cost=0;}safe.payload.activity=[];}safe.activity=[];
 try{if(current===next&&currentUser===uid)await(await db()).runAsync('INSERT INTO cache(user,body,at) VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET body=excluded.body,at=excluded.at',uid,JSON.stringify(safe),lastSync);}catch{/* Cache failure must never turn a committed sale into a failed one. */}
 return next;
}
async function savedContext(uid:string){
 try{
  const row=await(await db()).getFirstAsync<{body:string}>('SELECT body FROM sync_cache WHERE user=?',uid);
  if(!row)return undefined;
  const body=await openSnapshot(uid,row.body);return body?checked(JSON.parse(body)):undefined;
 }catch{return undefined;}
}
async function refreshForUser(uid:string){
 const generation=cacheGeneration;
 const cached=currentUser===uid&&!offline?current:!offline?await savedContext(uid):undefined;
 const known=cached?.orgId===selectedBranchId()?cached:undefined;
 const args=known?{p_org_id:known.orgId,p_updated_at:known.updatedAt,p_role:known.role,p_activity_id:known.payload?.activity?.[0]?.id||0}:{};
 let {data,error}=await supabase.rpc('get_store_crm_if_changed',args);
 // Keep compatibility with installations whose server has not received the new RPC yet.
 if(error?.code==='PGRST202'||error?.code==='42883')({data,error}=await supabase.rpc('get_store_crm_context'));
 if(error)throw error;
 if(await userId()!==uid||generation!==cacheGeneration){
  if(currentUser===uid&&current&&!offline&&current.orgId===selectedBranchId()&&await userId()===uid)return current;
  throw Error('Аккаунт изменился. Откройте магазин заново.');
 }
 if(data?.unchanged===true){
  if(!known||data.orgId!==known.orgId||data.role!==known.role||data.updatedAt!==known.updatedAt||data.activityId!==args.p_activity_id)throw Error('Некорректный ответ проверки версии');
  current=known;currentUser=uid;offline=false;lastSync=new Date().toISOString();
  backupConfirmed(known);
  try{await(await db()).runAsync('UPDATE cache SET at=? WHERE user=?',lastSync,uid);}catch{}
  try{await(await db()).runAsync('UPDATE sync_cache SET at=? WHERE user=?',lastSync,uid);}catch{}
  return known;
 }
 return accept(data,uid);
}
export async function refreshContext(){
 const uid=await userId();let task=refreshing.get(uid);
 if(!task){task=refreshForUser(uid);refreshing.set(uid,task);}
 try{return await task;}finally{if(refreshing.get(uid)===task)refreshing.delete(uid);}
}
export async function load():Promise<Store|null>{
 try{return(await refreshContext()).payload;}catch(e){
  const msg=(e as {message?:string})?.message||'';
  if(!/fetch|network|timeout|connection/i.test(msg))throw Error(errorText(e));
  const row=await(await db()).getFirstAsync<{body:string;at:string}>('SELECT body,at FROM cache WHERE user=?',await userId());
  if(!row||Date.now()-Date.parse(row.at)>8*3600000)throw Error('Нет связи. Подключите интернет для входа в магазин.');
  current=checked(JSON.parse(row.body));if(current.orgId!==selectedBranchId())throw Error('Нет сохранённых данных выбранного филиала');currentUser=await userId();offline=true;lastSync=row.at;return current.payload;
 }
}
export async function initialize(_demo=false){const uid=await userId();const {data,error}=await supabase.rpc('initialize_store');if(error)throw Error(errorText(error));return(await accept(data,uid)).payload;}
export const role=()=>current?.role||'user';
export const context=()=>current;
export async function clearLocal(){cacheGeneration++;current=undefined;currentUser=undefined;offline=false;lastSync='';try{await(await db()).execAsync('DELETE FROM cache; DELETE FROM sync_cache;');}catch{}await clearPhotoCache();}
async function uploadPhoto(uri:string,orgId:string,productId:string){
 if(uri.startsWith('storage://'))return uri;
 if(/^https?:/.test(uri)){const u=new URL(uri);const marker='/storage/v1/object/public/product-photos/';if(u.pathname.startsWith(marker))return 'storage://'+decodeURIComponent(u.pathname.slice(marker.length));throw Error('Выберите фотографию на устройстве');}
 const file=Platform.OS==='web'?undefined:new File(uri);if(file&&!file.exists)throw Error('Фотография не найдена');
 const bytes=file?await file.arrayBuffer():uri.startsWith('data:')?jpegDataBytes(uri):await(await fetch(uri)).arrayBuffer();
 const path=`${orgId}/${productId}/${randomUUID()}.jpg`;
 const {error}=await supabase.storage.from('product-photos').upload(path,bytes,{contentType:'image/jpeg',upsert:false});if(error)throw error;
 return 'storage://'+path;
}
export async function pendingOperations(){return(await db()).getAllAsync<{id:string;body:string}>('SELECT id,body FROM pending WHERE user=?',await userId());}
export function execute(command:Command,id:string):Promise<Store>{
 const task=queue.then(async()=>{
  if(offline)throw Error('Нет связи: продажи и оплаты сохраняются только после подтверждения сервера. Подключите интернет и нажмите «Обновить».');
  const uid=await userId(),database=await db();
  const pending=await database.getFirstAsync<{body:string}>('SELECT body FROM pending WHERE user=? AND id=?',uid,id);
  let prepared:Command=JSON.parse(pending?.body||JSON.stringify(command));
  if(!pending){
   if((await pendingOperations()).length)throw Error('Сначала проверьте неподтверждённую операцию.');
   const c=await refreshContext();if(!c.payload)throw Error('Администратор должен создать магазин');
   if(prepared.type==='product'||prepared.type==='productUpdate'||prepared.type==='productPhoto'){
    const p=prepared.type==='productPhoto'?prepared:prepared.product;
    if(p.photoUri)p.photoUri=await uploadPhoto(p.photoUri,c.orgId,prepared.type==='productPhoto'?prepared.productId:prepared.product.id);
   }
   if(prepared.type==='supplierReceipt'){
    for(const line of prepared.lines){const product=line.product;if(product?.photoUri)product.photoUri=await uploadPhoto(product.photoUri,c.orgId,product.id);}
   }
   await database.runAsync('INSERT INTO pending(user,id,body) VALUES(?,?,?)',uid,id,JSON.stringify(prepared));
  }
  const {data,error}=await supabase.rpc('execute_store_command',{p_command:prepared,p_id:id});
  if(error){
   // Known server rejection is final. A lost response remains retryable with the same ID.
   if(error.code&&error.code!=='')await database.runAsync('DELETE FROM pending WHERE user=? AND id=?',uid,id);
   throw Error(errorText(error));
  }
  const c=await accept(data,uid);
  try{await database.runAsync('DELETE FROM pending WHERE user=? AND id=?',uid,id);}catch{}
  if(!c.payload)throw Error('Сервер не вернул данные');return c.payload;
 });queue=task.catch(()=>{});return task;
}
export async function retryPending(){await refreshContext();for(const p of await pendingOperations())await execute(JSON.parse(p.body),p.id);return(await refreshContext()).payload;}
