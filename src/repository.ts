import * as SQLite from 'expo-sqlite';
import {File} from 'expo-file-system';
import {Platform} from 'react-native';
import {randomUUID} from 'expo-crypto';
import {type Activity,type Store,type Command} from './domain';
import {supabase} from './supabase';
import {reuseStore} from './syncState';
import {applyStoreDelta,isStoreDelta} from './storeDelta';
import {sealSnapshot,openSnapshot} from './cacheCipher';
import {clearPhotoCache} from './photoCache';
import {jpegDataBytes} from './photoBytes';
import {BranchDebtDecisionRejected,prepareIncomingTransferPhotos,sendBranchDebtOpening,sendBranchDebtPaymentDecision} from './branchTransfers';
import {karaBranchId,oshBranchId,selectedBranchId} from './branchSelection';
import {browserBackupSupported,writeBrowserBackup} from './browserBackup';
import {demoContext,demoExecute,demoMode} from './demoStore';
export type AccessRole='admin'|'user';
export type CloudContext={orgId:string;role:AccessRole;payload:Store|null;updatedAt:string|null;activity?:Activity[]};
let database:SQLite.SQLiteDatabase|undefined,current:CloudContext|undefined;
let databaseOpening:Promise<SQLite.SQLiteDatabase>|undefined;
let currentUser:string|undefined;
let queue:Promise<unknown>=Promise.resolve();
let snapshotWrites=Promise.resolve();
let offline=false,lastSync='';
const refreshing=new Map<string,Promise<CloudContext>>();
let cacheGeneration=0;
const legacyCommandServers=new Set<string>();
export const connection=()=>({offline,lastSync});
function backupConfirmed(c:CloudContext){
 if(Platform.OS!=='web'||!c.payload||c.role!=='admin'||typeof window==='undefined')return;
 if(typeof window.storeDesktop?.backupWrite==='function'){
  void window.storeDesktop.backupWrite(c.orgId,c.payload).catch(()=>window.storeDesktop?.notify('Ошибка резервного копирования','Проверьте папку в разделе «Резервные копии».'));
 }else if(browserBackupSupported()){
  void writeBrowserBackup(c.orgId,c.payload,c.updatedAt).catch(()=>{});
 }
}
async function db(){
 if(database)return database;
 if(!databaseOpening)databaseOpening=(async()=>{
  const opened=await SQLite.openDatabaseAsync('mobipart-v1.db');
  try{await opened.execAsync('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS cache(user TEXT PRIMARY KEY, body TEXT NOT NULL, at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS sync_cache(user TEXT PRIMARY KEY, body TEXT NOT NULL, at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS pending(user TEXT NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(user,id));');
   const columns=await opened.getAllAsync<{name:string}>('PRAGMA table_info(pending)');
   if(!columns.some(column=>column.name==='createdAt')){
    try{await opened.execAsync('ALTER TABLE pending ADD COLUMN createdAt TEXT');}catch(error){if(!/duplicate column name/i.test(String(error)))throw error;}
   }
   if(!columns.some(column=>column.name==='orgId')){
    try{
     await opened.execAsync('ALTER TABLE pending ADD COLUMN orgId TEXT');
     // Older clients prevented branch switches with pending writes. Record the
     // last branch cached by that account before a new snapshot can replace it.
     await opened.execAsync(`UPDATE pending SET orgId=(
      SELECT CASE WHEN json_valid(cache.body) THEN json_extract(cache.body,'$.orgId') END
        FROM cache WHERE cache.user=pending.user
     ) WHERE orgId IS NULL`);
    }catch(error){if(!/duplicate column name/i.test(String(error)))throw error;}
   }
   database=opened;return opened;}
  catch(e){try{await opened.closeAsync();}catch{}throw e;}
 })().finally(()=>{databaseOpening=undefined;});
 return databaseOpening;
}
async function userId(){const {data}=await supabase.auth.getSession();if(!data.session)throw Error('Войдите в аккаунт');return data.session.user.id;}
export function errorText(e:unknown){
 const detail=typeof e==='object'&&e!==null?e as {message?:unknown;code?:unknown}:undefined;
 const raw=typeof detail?.message==='string'&&detail.message.trim()?detail.message:typeof e==='string'?e:typeof detail?.code==='string'?detail.code:'Не удалось выполнить запрос. Повторите попытку.';
 if(raw==='RECEIPT_CHANGED')return 'Накладная изменилась. Обновите данные и откройте её снова.';
 if(raw==='RECEIPT_DUPLICATE_PRODUCT')return 'Товар повторяется. Укажите его количество в одной строке.';
 if(raw==='RECEIPT_INSUFFICIENT_STOCK')return 'На складе недостаточно товара, чтобы отменить ошибочное поступление.';
 if(raw==='RECEIPT_LATER_MOVEMENTS')return 'После этой накладной по товару были операции. Прямое исправление изменило бы складской учёт.';
 if(raw==='RECEIPT_COST_CONFLICT')return 'Текущая себестоимость не позволяет пересчитать остаток по этой накладной.';
 if(raw==='RECEIPT_BELOW_PAID')return 'Сумма исправленной накладной меньше уже внесённой оплаты.';
 if(raw==='INVALID_TRANSFER_CREDIT')return 'Для передачи в долг укажите цены и положительную итоговую сумму.';
 if(raw==='TRANSFER_RETURN_UNAVAILABLE')return 'Товары уже возвращены, недоступны или остаток изменился. Откройте исходную передачу заново.';
 if(raw==='INVALID_TRANSFER_PRODUCT_MATCH')return 'Выбранная карточка больше не подходит. Обновите предпросмотр и выберите карточку заново.';
 if(raw==='INVALID_TRANSFER_CATALOG_PRICE')return 'Проверьте оптовые и дилерские цены в корзине приёмки.';
 if(raw==='TRANSFER_GOODS_PAYMENT_LINKED')return 'Зачёт можно отменить вместе с отправкой до приёмки в Кара-Суу.';
 if(raw==='BRANCH_DEBT_REQUIRES_CONFIRMATION')return 'Изменения межфилиального долга требуют подтверждения второго филиала.';
 if(raw==='BRANCH_DEBT_REQUEST_UNAVAILABLE')return 'Заявка уже обработана.';
 if(raw==='TRANSFER_DEBT_LINKED')return 'Начисление связано с межфилиальной передачей.';
 if(raw==='INVALID_BRANCH_OPENING_DEBT')return 'Укажите положительную сумму начального долга и комментарий до 200 символов.';
 if(raw==='TRANSFER_PHOTOS_PENDING')return 'Фотографии ещё не доставлены. В филиале-отправителе откройте «Передачи → ⋯ → Повторить отправку». После завершения фотографии появятся в принимающем филиале.';
 if(raw==='TRANSFER_CANCELLED')return 'Отправитель отменил передачу. Обновите список.';
 if(raw==='PRODUCT_NOT_FOUND')return 'Карточка товара недоступна. Обновите данные и проверьте корзину каталога.';
 if(raw==='INVALID_ACCOUNT_PAYMENT')return 'Проверьте сумму, способ оплаты и длину комментария.';
 if(raw==='ADVANCE_ALREADY_REFUNDED')return 'Сначала отмените возврат аванса клиенту.';
 if(raw==='ADVANCE_FROM_PAYMENT')return 'Аванс можно отменить вместе с оплатой клиента.';
 if(raw==='GROUPED_PAYMENT')return 'Общую оплату можно отменить целиком из ведомости расчётов.';
 if(raw==='STALE_EXPENSE_CATEGORIES')return 'Категории расходов изменились на другом устройстве. Обновите данные и повторите.';
 if(raw==='INVALID_EXPENSE_CATEGORIES')return 'Проверьте названия категорий расходов. Названия должны быть уникальными.';
 const map:Record<string,string>={STALE_CATEGORIES:'Категории изменились на другом устройстве. Обновите данные и повторите.',INVALID_CATEGORIES:'Проверьте названия и список категорий.',SALE_PRICE_TOO_LOW:'Цена ниже текущей каталожной. Обновите товары и укажите новую цену.',SALE_PRICE_DISCOUNT:'Для позиции с повышенной ценой скидка не применяется.',INVALID_SUPPLIER:'Выберите поставщика или проверьте его название и телефон.',SUPPLIER_HAS_DEBT:'Сначала погасите долги перед поставщиком.',SUPPLIER_EXISTS:'Поставщик с таким названием уже есть.',RETURN_CONTACT_MISMATCH:'Этот контакт не связан с исходной продажей.',INVALID_TRANSFER_PRICE:'Проверьте цены и общую сумму передачи.',TRANSFER_UNAVAILABLE:'Передача уже принята или недоступна. Обновите список.',TRANSFER_UNIT_MISMATCH:'Единица измерения товара в принимающем филиале отличается. Проверьте карточку товара.',TRANSFER_PRODUCT_AMBIGUOUS:'В принимающем филиале найдено несколько товаров с таким штрихкодом или артикулом. Выберите нужную карточку в предпросмотре приёмки.',TRANSFER_NOT_CONFIGURED:'Передачи между филиалами ещё не подключены.',INVALID_ARTICLE:'Артикул: не больше 100 символов.',INVALID_STORE_NAME:'Введите название магазина до 80 символов.',STALE_STORE_NAME:'Название изменилось на другом устройстве. Обновите данные и повторите.',INVALID_RECEIPT_DETAILS:'Проверьте адрес и Instagram.',STALE_RECEIPT_DETAILS:'Реквизиты изменились на другом устройстве. Обновите данные и повторите.',SALE_HAS_RETURNS:'После возврата нельзя изменять исходную продажу или её оплаты.',INVALID_RETURN:'Выберите товары и корректное количество для возврата.',RETURN_EXCEEDS_SALE:'Это количество уже возвращено или превышает проданное.',EXPENSE_NOT_FOUND:'Расход не найден. Обновите данные.',INVALID_EXPENSE:'Проверьте сумму, комментарий и дату расхода.',INVALID_DATE:'Укажите корректную дату.',INVALID_DRAFT:'Проверьте данные черновика.',DRAFT_EXPIRED:'Черновик удалён или срок хранения 30 дней истёк.',DRAFT_LIMIT:'Можно сохранить не больше 200 черновиков.',INVALID_LOGIN:'Логин: 3–32 символа, a–z, 0–9, _ . -',LOGIN_NOT_FOUND:'Аккаунт с таким логином не найден.',CONTACT_HAS_DEBT:'Сначала погасите все долги контакта.',INVALID_CONTACT:'Проверьте имя и телефон контакта.',CONTACT_CHANGED:'Контакт изменился. Откройте его заново.',ALREADY_MEMBER:'Этот пользователь уже имеет доступ к магазину. Для изменения прав используйте его карточку.',EMAIL_NOT_FOUND:'Аккаунт с таким email не найден. Создайте нового сотрудника.',INVALID_EMAIL:'Проверьте email сотрудника.',DOCUMENT_HAS_PAYMENTS:'Сначала отмените погашения этой продажи в истории контакта.',USE_DOCUMENT:'Сумму и состав долга по продаже меняйте через документ.',DEBT_NOT_FOUND:'Долг не найден. Обновите данные.',PAYMENT_NOT_FOUND:'Платёж уже отменён или не найден.',DOCUMENT_NOT_FOUND:'Документ не найден.',CONTACT_NOT_FOUND:'Выбранный контакт не найден.',CONTACT_REQUIRED:'Выберите контакт или укажите имя.',INVALID_PAYMENT_METHOD:'Выберите наличные или перевод.',INSUFFICIENT_STOCK:'Недостаточно товара на складе. Обновите корзину.',OVERPAYMENT:'Оплата превышает остаток долга или сумму продажи.',ADMIN_REQUIRED:'Это действие доступно только администратору.',MEMBERSHIP_REQUIRED:'Доступ к магазину отключён. Обратитесь к администратору.',PRODUCT_CHANGED:'Товар изменился на другом телефоне. Закройте форму и откройте редактирование заново.',PRICE_CHANGED:'Цена товара изменилась. Обновите корзину перед оплатой.',STALE_STATE:'Данные изменились. Обновите экран.',OPERATION_ID_CONFLICT:'Этот номер операции уже использован. Откройте форму заново.',DUPLICATE_CODE:'Этот код товара уже используется.',INVALID_NUMBER:'Проверьте сумму и количество.',INVALID_QUANTITY:'Проверьте количество товара.',INVALID_DISCOUNT_PERCENT:'Проверьте процент скидки.',INVALID_DISCOUNT:'Скидка должна быть меньше суммы товаров.',INVALID_DEBT:'Укажите вид долга, сумму и корректную дату.',INVALID_DUE_TIME:'Выберите время в формате ЧЧ:ММ.',TRASH_EXPIRED:'Срок хранения товара в корзине истёк. Его нельзя восстановить.',CONTACT_EXISTS:'Контакт уже есть.',OWNER_PROTECTED:'Нельзя удалить владельца магазина.',INVALID_STAFF_CHANGE:'Нельзя изменить свой доступ или назначить такую роль.'};
 return map[raw]||raw;
}
function checked(value:unknown):CloudContext{
 if(!value||typeof value!=='object')throw Error('Некорректный ответ сервера');
 const c=value as CloudContext;if(typeof c.orgId!=='string'||!Object.prototype.hasOwnProperty.call(c,'payload')||(c.updatedAt!==null&&typeof c.updatedAt!=='string'))throw Error('Некорректный ответ сервера');if(c.role!=='admin'&&c.role!=='user')throw Error('Роль пользователя не назначена');
 if(c.payload&&c.payload.version!==1)throw Error('Неизвестная версия данных');
 if(c.payload&&Array.isArray(c.activity))c.payload.activity=c.activity;return c;
}
function saveSnapshot(next:CloudContext,uid:string,at:string,deferred:boolean){
 const stillCurrent=()=>current===next&&currentUser===uid&&selectedBranchId()===next.orgId;
 const task=snapshotWrites.then(async()=>{
  if(deferred)await new Promise<void>(resolve=>setTimeout(resolve,0));
  if(!stillCurrent())return;
  backupConfirmed(next);
  const database=await db();
  if(!stillCurrent())return;
  // The offline view is redacted. The full snapshot is stored only after encryption.
  const safe:CloudContext={...next,role:'user',activity:[]};
  if(next.payload){
   const {suppliers:_,branchDebtRequests:_privateRequests,...payload}=next.payload;
   safe.payload={...payload,activity:[],
    products:payload.products.map(({receivedCost:_receivedCost,...product})=>({...product,cost:0})),
    movements:payload.movements.filter(m=>m.kind!=='purchase').map(m=>({
     ...m,cogs:0,...(m.lines?{lines:m.lines.map(line=>({...line,cost:0}))}:{}),
    })),
   };
  }
  try{
   await database.runAsync('INSERT INTO cache(user,body,at) VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET body=excluded.body,at=excluded.at',uid,JSON.stringify(safe),at);
  }catch{/* Cache failure does not invalidate a server-confirmed operation. */}
  if(!stillCurrent())return;
  try{
   const body=await sealSnapshot(uid,JSON.stringify(next));
   if(stillCurrent())await database.runAsync('INSERT INTO sync_cache(user,body,at) VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET body=excluded.body,at=excluded.at',uid,body,at);
  }catch{/* The redacted offline cache remains usable if encryption fails. */}
 });
 snapshotWrites=task.catch(()=>{});
 return snapshotWrites;
}
async function accept(data:unknown,uid:string,deferSnapshot=false,base?:CloudContext):Promise<CloudContext>{
 if(await userId()!==uid)throw Error('Аккаунт изменился. Откройте магазин заново.');
 if(base&&current!==base)return refreshForUser(uid,true);
 const next=checked(data);
 if(next.orgId!==selectedBranchId())throw Error('Филиал изменился. Повторите операцию.');
 if(currentUser===uid&&current?.orgId===next.orgId&&current.role===next.role&&!offline)next.payload=reuseStore(current.payload,next.payload);
 current=next;currentUser=uid;offline=false;lastSync=new Date().toISOString();cacheGeneration++;
 const saved=saveSnapshot(next,uid,lastSync,deferSnapshot);
 if(!deferSnapshot)await saved;
 return next;
}
async function savedContext(uid:string){
 try{
  const row=await(await db()).getFirstAsync<{body:string}>('SELECT body FROM sync_cache WHERE user=?',uid);
  if(!row)return undefined;
  const body=await openSnapshot(uid,row.body);return body?checked(JSON.parse(body)):undefined;
 }catch{return undefined;}
}
async function refreshForUser(uid:string,forceFull=false):Promise<CloudContext>{
 const generation=cacheGeneration;
 const cached=forceFull||offline?undefined:currentUser===uid?current:await savedContext(uid);
 const known=cached?.orgId===selectedBranchId()?cached:undefined;
 const args=known?{p_org_id:known.orgId,p_updated_at:known.updatedAt,p_role:known.role,p_activity_id:known.payload?.activity?.[0]?.id||0}:{};
 let {data,error}=forceFull?await supabase.rpc('get_store_crm_context'):await supabase.rpc('get_store_crm_if_changed',args);
 // Keep compatibility with installations whose server has not received the new RPC yet.
 if(!forceFull&&(error?.code==='PGRST202'||error?.code==='42883'))({data,error}=await supabase.rpc('get_store_crm_context'));
 if(error)throw error;
 if(await userId()!==uid||generation!==cacheGeneration){
  if(currentUser===uid&&current&&!offline&&current.orgId===selectedBranchId()&&await userId()===uid)return current;
  throw Error('Аккаунт изменился. Откройте магазин заново.');
 }
 if(data?.unchanged===true){
  if(!known||data.orgId!==known.orgId||data.role!==known.role||data.updatedAt!==known.updatedAt||data.activityId!==args.p_activity_id)throw Error('Некорректный ответ проверки версии');
  current=known;currentUser=uid;offline=false;lastSync=new Date().toISOString();
  await snapshotWrites;
  if(current!==known||currentUser!==uid||selectedBranchId()!==known.orgId){
   if(currentUser===uid&&current?.orgId===selectedBranchId()&&!offline)return current;
   throw Error('Аккаунт или филиал изменился. Откройте магазин заново.');
  }
  backupConfirmed(known);
  try{await(await db()).runAsync('UPDATE cache SET at=? WHERE user=?',lastSync,uid);}catch{}
  try{await(await db()).runAsync('UPDATE sync_cache SET at=? WHERE user=?',lastSync,uid);}catch{}
  return known;
 }
 return accept(data,uid);
}
export async function refreshContext(){
 if(demoMode){current=demoContext();return current;}
 const uid=await userId();let task=refreshing.get(uid);
 if(!task){task=refreshForUser(uid);refreshing.set(uid,task);}
 try{return await task;}finally{if(refreshing.get(uid)===task)refreshing.delete(uid);}
}
export async function load():Promise<Store|null>{
 const generation=cacheGeneration;
 const branch=selectedBranchId();
 try{return(await refreshContext()).payload;}catch(e){
  const msg=(e as {message?:string})?.message||'';
  if(!/fetch|network|timeout|connection/i.test(msg))throw Error(errorText(e));
  const uid=await userId();
  await snapshotWrites;
  const row=await(await db()).getFirstAsync<{body:string;at:string}>('SELECT body,at FROM cache WHERE user=?',uid);
  if(uid!==await userId()||branch!==selectedBranchId())throw Error('Аккаунт или филиал изменился. Откройте магазин заново.');
  if(generation!==cacheGeneration){
   if(currentUser===uid&&current&&current.orgId===branch)return current.payload;
   throw Error('Аккаунт или филиал изменился. Откройте магазин заново.');
  }
  if(!row||Date.now()-Date.parse(row.at)>8*3600000)throw Error('Нет связи. Подключите интернет для входа в магазин.');
  const saved=checked(JSON.parse(row.body));if(saved.orgId!==branch)throw Error('Нет сохранённых данных выбранного филиала');
  current=saved;currentUser=uid;offline=true;lastSync=row.at;return current.payload;
 }
}
export async function initialize(_demo=false){const uid=await userId();const {data,error}=await supabase.rpc('initialize_store');if(error)throw Error(errorText(error));return(await accept(data,uid)).payload;}
export const role=()=>current?.role||'user';
export const context=()=>current;
export async function clearLocal(){cacheGeneration++;current=undefined;currentUser=undefined;offline=false;lastSync='';await snapshotWrites;try{await(await db()).execAsync('DELETE FROM cache; DELETE FROM sync_cache;');}catch{}await clearPhotoCache();}
async function uploadPhoto(uri:string,orgId:string,productId:string,pathOverride?:string){
 if(uri.startsWith('storage://'))return uri;
 if(/^https?:/.test(uri)){const u=new URL(uri);const marker='/storage/v1/object/public/product-photos/';if(u.pathname.startsWith(marker))return 'storage://'+decodeURIComponent(u.pathname.slice(marker.length));throw Error('Выберите фотографию на устройстве');}
 const file=Platform.OS==='web'?undefined:new File(uri);if(file&&!file.exists)throw Error('Фотография не найдена');
 const bytes=file?await file.arrayBuffer():uri.startsWith('data:')?jpegDataBytes(uri):await(await fetch(uri)).arrayBuffer();
 const path=pathOverride??`${orgId}/${productId}/${randomUUID()}.jpg`;
 const {error}=await supabase.storage.from('product-photos').upload(path,bytes,{contentType:'image/jpeg',upsert:false});if(error)throw error;
 return 'storage://'+path;
}
export type PendingOperation={id:string;body:string;orgId:string|null;createdAt:string|null};
export async function pendingOperations(){
 if(demoMode)return [];
 return (await db()).getAllAsync<PendingOperation>('SELECT id,body,orgId,createdAt FROM pending WHERE user=? ORDER BY rowid',await userId());
}

function definitiveCommandRejection(error:{code?:string;message?:string},status:number){
 return status>=400&&status<500&&error.code==='P0001'&&
  error.message!=='AUTH_REQUIRED'&&error.message!=='MEMBERSHIP_REQUIRED';
}
export function execute(command:Command,id:string,expectedUser?:string,onRequest?:()=>void):Promise<Store>{
 if(demoMode)return Promise.resolve().then(()=>{onRequest?.();const result=demoExecute(command,id);current=demoContext();return result;});
 const branch=selectedBranchId();
 const assertBranch=()=>{if(branch!==selectedBranchId())throw Error('Филиал изменился. Повторите операцию.');};
 const task=queue.then(async()=>{
  assertBranch();
  if(offline)throw Error('Нет связи: продажи и оплаты сохраняются только после подтверждения сервера. Подключите интернет и нажмите «Обновить».');
  const uid=await userId();
  if(expectedUser!==undefined&&uid!==expectedUser)throw Error('Аккаунт изменился. Откройте магазин заново.');
  const database=await db();
  const pending=await database.getFirstAsync<PendingOperation>('SELECT id,body,orgId,createdAt FROM pending WHERE user=? AND id=?',uid,id);
  if(pending&&(!pending.orgId||pending.orgId!==branch))throw Error(pending.orgId?'Операция ожидает подтверждения в другом филиале.':'У операции не указан филиал. Обратитесь к администратору.');
  let prepared:Command=JSON.parse(pending?.body||JSON.stringify(command));
  if(!pending){
   if(await database.getFirstAsync('SELECT 1 FROM pending WHERE user=? LIMIT 1',uid))throw Error('Сначала проверьте неподтверждённую операцию.');
   // The mutation RPC already checks access, current data and command preconditions.
   const c=currentUser===uid&&current?.orgId===branch&&current?.payload?current:await refreshContext();
   if(!c?.payload)throw Error('Администратор должен создать магазин');
   if(prepared.type==='product'||prepared.type==='productUpdate'){
    const p=prepared.product;if(p.photoUri)p.photoUri=await uploadPhoto(p.photoUri,c.orgId,p.id);
   }else if((prepared.type==='productPhoto'||prepared.type==='productMedia')&&prepared.photoUri){
    prepared.photoUri=await uploadPhoto(prepared.photoUri,c.orgId,prepared.productId);
   }
   if(prepared.type==='productImport'){
    const photos=prepared.products.flatMap((product,index)=>product.photoUri?[{product,index,uri:product.photoUri}]:[]);
    const uploaded:string[]=[];
    try{
     for(let start=0;start<photos.length;start+=4){
      assertBranch();
      const results=await Promise.allSettled(photos.slice(start,start+4).map(async({product,index,uri})=>{
       const path=c.orgId+'/catalog-import/'+id+'/'+(index+1)+'.jpg';
       product.photoUri=await uploadPhoto(uri,c.orgId,'',path);
       uploaded.push(path);
      }));
      const failed=results.find(result=>result.status==='rejected');
      if(failed)throw failed.reason;
     }
    }catch(error){
     if(uploaded.length&&branch===selectedBranchId())await supabase.storage.from('product-photos').remove(uploaded).catch(()=>{});
     throw error;
    }
   }
   if(prepared.type==='branchTransferSend')prepared.includePhotos=true;
   if(prepared.type==='branchTransferRestoreDetails'&&prepared.restorePhotos)await prepareIncomingTransferPhotos(c.orgId,prepared.transferId,true);
   if(prepared.type==='supplierReceipt'){
    for(const line of prepared.lines){const product=line.product;if(product?.photoUri)product.photoUri=await uploadPhoto(product.photoUri,c.orgId,product.id);}
   }
   assertBranch();
   await database.runAsync('INSERT INTO pending(user,id,body,orgId,createdAt) VALUES(?,?,?,?,?)',uid,id,JSON.stringify(prepared),c.orgId,new Date().toISOString());
  }
  if(branch!==selectedBranchId()){
   if(!pending)await database.runAsync('DELETE FROM pending WHERE user=? AND id=?',uid,id);
   assertBranch();
  }
  if(await userId()!==uid)throw Error('Аккаунт изменился. Откройте магазин заново.');
 assertBranch();
  onRequest?.();
  if((branch===karaBranchId||branch===oshBranchId)&&(prepared.type==='branchDebtOpening'||prepared.type==='branchDebtPaymentDecision')){
   if(prepared.type==='branchDebtOpening')await sendBranchDebtOpening(id,prepared.amount,prepared.note);
   else try{await sendBranchDebtPaymentDecision(id,prepared.requestId,prepared.accept);}
   catch(error){
    if(error instanceof BranchDebtDecisionRejected)await database.runAsync('DELETE FROM pending WHERE user=? AND id=?',uid,id);
    throw error;
   }
   await database.runAsync('DELETE FROM pending WHERE user=? AND id=?',uid,id);
   assertBranch();
   const snapshot=currentUser===uid&&current?.orgId===branch?current:await refreshForUser(uid);
   if(!snapshot?.payload)throw Error('Сервер не вернул данные');
   return snapshot.payload;
  }
  const args={p_command:prepared,p_id:id};
  const base=currentUser===uid&&current&&current.orgId===branch&&current.payload&&current.updatedAt&&!offline?current:undefined;
  let response;
  if(base&&!legacyCommandServers.has(base.orgId)){
   response=await supabase.rpc('execute_store_command_delta',{
    ...args,p_org_id:base.orgId,p_updated_at:base.updatedAt,p_role:base.role,p_activity_id:base.payload?.activity?.[0]?.id||0,
   });
   if(response.error?.code==='PGRST202'){
    legacyCommandServers.add(base.orgId);
    assertBranch();
    if(await userId()!==uid)throw Error('Аккаунт изменился. Откройте магазин заново.');
    assertBranch();
    response=await supabase.rpc('execute_store_command',args);
   }
  }else{
   response=await supabase.rpc('execute_store_command',args);
  }
  const {data,error,status}=response;
  if(error){
   // Known server rejection is final. A lost response remains retryable with the same ID.
   if(definitiveCommandRejection(error,status))await database.runAsync('DELETE FROM pending WHERE user=? AND id=?',uid,id);
   throw Error(errorText(error));
  }
  const delta=isStoreDelta(data);
  const merged=delta&&base?applyStoreDelta(base,data):undefined;
  assertBranch();
  const c=delta&&!merged?await refreshForUser(uid,true):await accept(merged||data,uid,true,merged?base:undefined);
  try{await database.runAsync('DELETE FROM pending WHERE user=? AND id=?',uid,id);}catch{}
  if(!c.payload)throw Error('Сервер не вернул данные');return c.payload;
 });queue=task.catch(()=>{});return task;
}
export async function retryPending(){
 const uid=await userId();
 const branch=selectedBranchId();
 const waiting=await pendingOperations();
 if(waiting.some(p=>!p.orgId))throw Error('У старой операции не указан филиал. Обратитесь к администратору.');
 if(waiting.some(p=>p.orgId!==branch))throw Error('Откройте филиал, в котором была создана операция.');
 let snapshot=currentUser===uid&&current&&current.orgId===branch&&current.payload&&!offline?current.payload:(await refreshContext()).payload;
 for(const p of waiting){
  if(selectedBranchId()!==branch)throw Error('Филиал изменился. Повторите проверку.');
  snapshot=await execute(JSON.parse(p.body),p.id,uid);
 }
 return snapshot;
}
