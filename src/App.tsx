import {ProductImportPanel} from './ProductImportPanel';
import {TransferPush} from './TransferPush';
import {ContactImportPanel} from './ContactImportPanel';
import {SaleContactField} from './SaleContactField';
import {Intro} from './Intro';
import {MobipartLoading} from './MobipartLoading';
import {initializeBranch,setBranch,type Branch} from './branches';
import {demoId,demoMode,resetDemo} from './demoStore';
import {ReceiptCorrection} from './ReceiptCorrection';
import {karaBranchId,oshBranchId,selectedBranchId} from './branchSelection';
import {cancelOutgoingTransfer,deliverPendingTransfers,incomingTransfers,loadBranchReceivable,pendingAcceptedTransferPhotos,transferPeer,transferTermsLabel,type BranchReceivable,type IncomingTransfer} from './branchTransfers';
import {TransferHistory} from './TransferHistory';
import {salesByDay,salesByMonthRange} from './salesChart';
import {activityValue,activityActor} from './activity';
import {loginLabel} from './login';
import React,{useCallback,useDeferredValue,useEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,Alert,Animated,AppState,BackHandler,Easing,FlatList,KeyboardAvoidingView,Linking,Modal,Platform,Pressable,ScrollView,Switch,useWindowDimensions,View} from 'react-native';
import {Text,TextInput,InterfaceTypography} from './InterfaceTypography';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {counterColumns,orderProducts,productSearchRank,productColumns,defaultCatalogCategories,readCatalogCategories,groupCatalogCategories,catalogCategoryFilter,withPendingProductArchives,type PendingProductArchive,type CatalogCategory,type ProductOrder,type ProductGridColumns} from './catalogView';
import {CatalogCategoriesEditor} from './CatalogCategoriesEditor';
import {CatalogCategoryMenu} from './CatalogCategoryMenu';
import {StoreBrand} from './StoreBrand';
import {frontCartEntries} from './cartOrder';
import {useCameraPermissions} from 'expo-camera';
import {ScannerCamera} from './ScannerCamera';
import {PhotoSearch} from './PhotoSearch';
import {createPhotoIndex} from './photoIndex';
import {keyboardScanner} from './keyboardScanner';
import {HomeActions,HomeOverview} from './HomeOverview';
import {MoreGroup} from './MoreMenu';
import {Contact as DeviceContact,requestPermissionsAsync as requestContactsPermissionsAsync} from 'expo-contacts';
import {randomUUID} from 'expo-crypto';
import {ExpenseCategoryField} from './ExpenseCategoryField';
import {apply,day,discountAmount,expenseCategoryNames,lineTotal,money,movementDisplayTitle,reportPeriodBounds,totals,storeReport,saleReturnLines,empty,transferPriceLabel,type Movement,type Store,type Product,type Command,type Debt,type Contact,type ReportPeriod,type TransferPriceTier} from './domain';
import {saleDocumentTitle,saleReceipt,saleReceiptDisplay,documentMoney,stockReceipt,movementDocumentNumber,receiptInCurrency,hasSaleDocument,receiptAdministrator,type Receipt} from './receipt';
import {CurrencyDisplayContext,currencyDisplay} from './CurrencyDisplay';
import {documentCurrency,toDollars,toSom,validDollarRate,type Currency} from './currency';
import {DollarRateSettings,ReceiptSettings,StoreNameSettings} from './ReceiptSettings';
import {outputReceipt} from './printReceipt';
import {execute,initialize,load,connection,pendingOperations,retryPending,clearLocal,errorText,type PendingOperation} from './repository';
import {enableReminders,reconcile,clearReminders} from './reminders';
import {exportData} from './export';
import {pickPhoto} from './photos';
import {PhotoEditor,ProductPhoto,ProductPhotoPreview} from './ProductPhoto';
import {SaleReturn} from './SaleReturn';
import {ReturnCheckout} from './ReturnCheckout';
import {IncomingTransfersPanel,SupplierPanel} from './StockDocuments';
import {ReceiptCheckout} from './ReceiptCheckout';
import {BackupLocation} from './BackupLocation';
import type {prepareReceiptImport} from './receiptQuote';
import {ProductHistory} from './ProductHistory';
import {ProductBarcodeField,ProductLabelPreview} from './ProductBarcodeField';
import {generateProductCode} from './productLabels';
import {ProductCategoryField} from './ProductCategoryField';
import {ReportsPanel} from './ReportsPanel';
import {ProductCard} from './ProductCard';
import {CatalogExport} from './CatalogExport';
import {DebtHistory} from './DebtHistory';
import {DebtSummary} from './DebtSummary';
import {branchDebtBalance,customerForAdvance,debtAccounts,debtAccountId,findDebtAccount,orderDebtAccounts,saleCustomer,type DebtAccount,type DebtOrder} from './debtAccounts';
import {describePendingOperation} from './pendingOperation';
import {saleCatalogPrice,unitSalePrice,type SalePriceTier} from './salePricing';
import {Button,Card,Label,Title,Field,Row,Donut,Icon,useTheme,ThemeProvider,ThemeSettings,ActionMenu} from './ui';
import {CartButton,type FlyHandle,type FlyTrigger} from './CartWidget';
import {DraftsButton} from './DraftsButton';
import {PasswordSettings} from './PasswordSettings';
import {DateTimeField} from './DateTimeField';
import {documentTabLabels,filterDocuments,type DocumentDateRange,type DocumentTab} from './documentList';
import {WhatsAppSettings} from './WhatsAppSettings';
import {StoreAdmin} from './StoreAdmin';
import {AuthScreen} from './AuthScreen';
import {ContactCard} from './ContactCard';
import {ContactActivity} from './ContactActivity';
import {WorkspaceShell} from './WorkspaceShell';
import {design} from './designTokens';
import {supabase} from './supabase';
import {role,type AccessRole} from './repository';
type Page='Главная'|'Продажи'|'Товары'|'Долги'|'Ещё'|'Контакты'|'Отчёты'|'Документы'|'Бот'|'История'|'Сотрудники'|'Копии'|'WhatsApp'|'Пароль'|'Возврат'|'Поставщики'|'Передачи'|'Приёмка'|'Журнал операций';
type ScreenItem=
 | {kind:'product';item:Store['products'][number]}
 | {kind:'debt';item:DebtAccount}
 | {kind:'contact';item:Store['contacts'][number]}
 | {kind:'activity';item:NonNullable<Store['activity']>[number]}
 | {kind:'movement';item:Store['movements'][number]};
const screenItemKey=(row:ScreenItem)=>row.kind+'-'+row.item.id;
const EMPTY_STORE=empty();
type Form='receiptProduct'|'product'|'productEdit'|'photo'|'contact'|'contactEdit'|'expense'|'expenseEdit'|'debt'|'debtEdit'|'branchDebtOpening'|'purchase'|'payment'|'accountPayment'|'paymentEdit'|'checkout'|null;
const newReceiptFields=()=>({id:randomUUID(),values:{qty:'1',minimum:'3',cost:'0',category:'Прочее',unit:'шт.'} as Record<string,string>});
function phoneFromDevice(raw:string){
 const digits=raw.replace(/\D/g,'');
 if(raw.trim().startsWith('+')&&digits)return '+'+digits;
 if(digits.startsWith('996')&&digits.length===12)return '+'+digits;
 if(digits.startsWith('0')&&digits.length===10)return '+996'+digits.slice(1);
 if(digits.length===9)return '+996'+digits;
 return raw.trim().replace(/[\s().-]/g,'');
}
export default function App(){const [intro,setIntro]=useState(true);const finishIntro=useCallback(()=>setIntro(false),[]);return <ThemeProvider><InterfaceTypography><View style={{flex:1}}><View style={{flex:1}} accessibilityElementsHidden={intro} importantForAccessibility={intro?"no-hide-descendants":"auto"}><AppContent/></View>{intro&&<Intro onFinish={finishIntro}/>}</View></InterfaceTypography></ThemeProvider>;}
function AppContent(){return demoMode?<SafeAreaProvider><Main accountId={demoId} email="demo@example.invalid"/></SafeAreaProvider>:<AuthenticatedApp/>;}
function AuthenticatedApp(){
 const [ready,setReady]=useState(false),[session,setSession]=useState<Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session']>(null);
 useEffect(()=>{void supabase.auth.getSession().then(({data})=>{setSession(data.session);setReady(true);}).catch(()=>setReady(true));const {data}=supabase.auth.onAuthStateChange((_event,next)=>{setSession(next);setReady(true);});const listener=AppState.addEventListener('change',state=>{if(state==='active')supabase.auth.startAutoRefresh();else supabase.auth.stopAutoRefresh();});return()=>{listener.remove();data.subscription.unsubscribe();};},[]);
 return <SafeAreaProvider>{!ready?<MobipartLoading/>:session?<Main key={session.user.id} accountId={session.user.id} email={session.user.email||''}/>:<AuthScreen/>}</SafeAreaProvider>;
}
function Main({email,accountId}:{email:string;accountId:string}){
 const [login,setLogin]=useState(()=>loginLabel(email));
 useEffect(()=>{if(demoMode){setLogin('Демо');return;}let live=true;void supabase.rpc('store_my_login').then(({data,error})=>{if(!error&&data&&live)setLogin(data);});return()=>{live=false;};},[]);
 const [correctingReceipt,setCorrectingReceipt]=useState<Movement>();
 const [draftId,setDraftId]=useState('');
 const [documentTab,setDocumentTab]=useState<DocumentTab>('all');
 const [documentDateOpen,setDocumentDateOpen]=useState(false);
 const [documentRange,setDocumentRange]=useState<DocumentDateRange|null>(null);
 const {C,styles}=useTheme();
 const {width}=useWindowDimensions();
 const desktop=Platform.OS==='web'&&width>=design.desktop.breakpoint,wideCart=desktop&&width>=design.desktop.cartBreakpoint;
 const [catalogWidth,setCatalogWidth]=useState(width);
 const [productCategory,setProductCategory]=useState(''),[legacyCategories,setLegacyCategories]=useState<CatalogCategory[]>(),[categoriesOpen,setCategoriesOpen]=useState(false);

 async function saveCategories(categories:CatalogCategory[]){if(!store||access!=='admin')throw Error('Изменение категорий доступно администратору.');if(connection().offline||pendingCount)throw Error('Для сохранения категорий подключитесь к интернету.');operation.current=randomUUID();const ok=await commit({type:'catalogCategories',categories,previous:store.catalogCategories??catalogCategories,expected:store.catalogCategories??null},false);if(!ok)throw Error('Не удалось сохранить категории. Обновите данные и повторите.');}
 const [productLayout,setProductLayout]=useState<'list'|'grid'>('list'),[productOrder,setProductOrder]=useState<ProductOrder>('alphabetical'),[productGridColumns,setProductGridColumns]=useState<ProductGridColumns>(4),[viewLoaded,setViewLoaded]=useState(false),[showPhotos,setShowPhotos]=useState(true);
 const [inStockOnly,setInStockOnly]=useState(false);
 useEffect(()=>{let live=true;void AsyncStorage.getItem('mobipart.catalogView').then(raw=>{if(!live||!raw)return;const saved=JSON.parse(raw);if(typeof saved.showPhotos==='boolean')setShowPhotos(saved.showPhotos);if(typeof saved.inStockOnly==='boolean')setInStockOnly(saved.inStockOnly);if(saved.layout==='list'||saved.layout==='grid')setProductLayout(saved.layout);if(saved.order==='alphabetical'||saved.order==='newest'||saved.order==='oldest')setProductOrder(saved.order);if([4,5,6,7,8].includes(saved.gridColumns))setProductGridColumns(saved.gridColumns);}).catch(()=>{}).finally(()=>{if(live)setViewLoaded(true);});return()=>{live=false;};},[]);
 useEffect(()=>{if(viewLoaded)void AsyncStorage.setItem('mobipart.catalogView',JSON.stringify({layout:productLayout,order:productOrder,gridColumns:productGridColumns,showPhotos,inStockOnly})).catch(()=>{});},[productLayout,productOrder,productGridColumns,showPhotos,inStockOnly,viewLoaded]);
 const [settingsSection,setSettingsSection]=useState('');
 const [searchAutofocus,setSearchAutofocus]=useState(true);
 const [searchPreferenceReady,setSearchPreferenceReady]=useState(false);
 const productSearchRef=useRef<TextInput>(null);
 useEffect(()=>{
  let live=true;
  void AsyncStorage.getItem('mobipart.searchAutofocus').then(value=>{
   if(live&&value!==null)setSearchAutofocus(value==='true');
  }).catch(()=>{}).finally(()=>{if(live)setSearchPreferenceReady(true);});
  return()=>{live=false;};
 },[]);
 function changeSearchAutofocus(enabled:boolean){
  setSearchAutofocus(enabled);
  void AsyncStorage.setItem('mobipart.searchAutofocus',String(enabled)).catch(()=>{});
 }
 const [catalogExportOpen,setCatalogExportOpen]=useState(false);
 const [debtSummaryOpen,setDebtSummaryOpen]=useState(false);
 const [selectedDebtAccount,setSelectedDebtAccount]=useState('');
 const [saleContactId,setSaleContactId]=useState('');
 const [debtOrder,setDebtOrder]=useState<DebtOrder>('balance');
 const [debtRange,setDebtRange]=useState<{since:string;until:string}|null>(null);
 const [gridInputOpen,setGridInputOpen]=useState(false),[gridInput,setGridInput]=useState('4');
 const [reminderGroups,setReminderGroups]=useState({receivable:false,payable:false});
 const [confirmedStore,setStore]=useState<Store|null>(null),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState(''),[pending,setPending]=useState<PendingOperation[]>([]);
 const pendingCount=pending.length;
 const [pendingError,setPendingError]=useState('');
 const automaticPendingKey=useRef('');
 const archiveQueue=useRef(new Map<string,PendingProductArchive>());
 const [archiveChanges,setArchiveChanges]=useState<ReadonlyMap<string,PendingProductArchive>>(()=>new Map());
 const store=useMemo(()=>withPendingProductArchives(confirmedStore,archiveChanges),[confirmedStore,archiveChanges]);
 const catalogCategories=useMemo(()=>store?.catalogCategories==null?defaultCatalogCategories:readCatalogCategories(store.catalogCategories),[store?.catalogCategories]);
 const catalogGroups=useMemo(()=>groupCatalogCategories(catalogCategories),[catalogCategories]);
 useEffect(()=>{
  setProductCategory(selected=>catalogGroups.some(group=>group.id===selected||group.entries.some(({category})=>category.id===selected))?selected:'');
 },[catalogGroups]);
 const [preferredCurrency,setPreferredCurrency]=useState<Currency>('KGS');
 useEffect(()=>{let live=true;void AsyncStorage.getItem('mobipart.currency').then(value=>{if(live&&value==='USD')setPreferredCurrency('USD');}).catch(()=>{});return()=>{live=false;};},[]);
 const displayedCurrency=useMemo(()=>currencyDisplay(preferredCurrency,store?.dollarRate),[preferredCurrency,store?.dollarRate]);
 const {format}=displayedCurrency;
 const currentDocumentCurrency=useMemo(()=>documentCurrency(displayedCurrency.currency,store?.dollarRate),[displayedCurrency.currency,store?.dollarRate]);
 function switchCurrency(){
  const next=displayedCurrency.currency==='USD'?'KGS':'USD';
  setPreferredCurrency(next);
  void AsyncStorage.setItem('mobipart.currency',next).catch(()=>{});
 }
 const [access,setAccess]=useState<AccessRole>('user');
 const canRecoverCategories=categoriesOpen&&access==='admin'&&store!==null&&store.catalogCategories==null;
 useEffect(()=>{
  setLegacyCategories(undefined);
  if(!canRecoverCategories)return;
  let active=true;
  void AsyncStorage.getItem('mobipart.catalogCategories').then(raw=>{
   if(active&&raw!==null)setLegacyCategories(readCatalogCategories(JSON.parse(raw)));
  }).catch(()=>{});
  return()=>{active=false;};
 },[canRecoverCategories]);
 const [branches,setBranches]=useState<Branch[]>([]);

 const [page,setPage]=useState<Page>('Главная'),[form,setForm]=useState<Form>(null),[values,setValues]=useState<Record<string,string>>({}),[error,setError]=useState(''),[busy,setBusy]=useState(false),[toast,setToast]=useState('');

 const [photoPreview,setPhotoPreview]=useState<{uri:string;name:string}|null>(null);
 const previewProductPhoto=useCallback((product:Product)=>{if(product.photoUri)setPhotoPreview({uri:product.photoUri,name:product.name});},[]);
 const [photoSearchOpen,setPhotoSearchOpen]=useState(false),[photoProductId,setPhotoProductId]=useState('');
 const [cartOrder,setCartOrder]=useState<string[]>([]);
 const [cartPrices,setCartPrices]=useState<Record<string,string>>({});
 const [salePriceTier,setSalePriceTier]=useState<SalePriceTier>('wholesale');
 const [search,updateSearch]=useState(''),[exactScan,setExactScan]=useState(''),[documentSearch,setDocumentSearch]=useState(''),[documentPage,setDocumentPage]=useState(1),[side,setSide]=useState<Debt['side']>('receivable'),[cart,setCart]=useState<Record<string,number>>({}),[cartDiscounts,setCartDiscounts]=useState<Record<string,string>>({}),[cartPopup,setCartPopup]=useState<{product:Store['products'][number];quantity:number}|null>(null),[period,setPeriod]=useState<ReportPeriod|'custom'>('week'),[customReportRange,setCustomReportRange]=useState<{since:string;until:string}|null>(null),[selectedSale,setSelectedSale]=useState(''),[trashView,setTrashView]=useState(false),[lowStockOpen,setLowStockOpen]=useState(false);
 const [returnCart,setReturnCart]=useState<Record<string,number>>({});
 const [returnOrder,setReturnOrder]=useState<string[]>([]);
 const [returnCheckout,setReturnCheckout]=useState(false);
 const returnCartOperation=useRef('');
 const [journalSearch,setJournalSearch]=useState('');
 const [receiptCart,setReceiptCart]=useState<Record<string,number>>({}),[receiptOrder,setReceiptOrder]=useState<string[]>([]),[receiptCheckout,setReceiptCheckout]=useState(false);
 const [receiptCostEdits,setReceiptCostEdits]=useState<Record<string,string>>({});
 const [transferPrices,setTransferPrices]=useState<Record<string,Partial<Record<Exclude<TransferPriceTier,'cost'>,string>>>>({});
 const [transferTier,setTransferTier]=useState<Exclude<TransferPriceTier,'cost'>>('wholesale');
 const [transferOnCredit,setTransferOnCredit]=useState(true);
 const [transferCart,setTransferCart]=useState<Record<string,number>>({});
 const [transferOrder,setTransferOrder]=useState<string[]>([]);
 const [transferCheckout,setTransferCheckout]=useState(false);
 const stockFilterAvailable=page==='Продажи'||(page==='Товары'&&!trashView);
 const filterByStock=stockFilterAvailable&&inStockOnly;
 const showStock=Platform.OS!=='web'||access==='admin'||page==='Товары'||page==='Продажи';
 const isTransfer=page==='Передачи'&&access==='admin'&&!!transferPeer(selectedBranchId());
 const isReturn=page==='Возврат',isReceipt=page==='Приёмка',isCounter=page==='Продажи'||isReturn||isReceipt||isTransfer;
 const activeCart=isReturn?returnCart:isReceipt?receiptCart:isTransfer?transferCart:cart;
 const setActiveCart=isReturn?setReturnCart:isReceipt?setReceiptCart:isTransfer?setTransferCart:setCart;
 const setActiveOrder=isReturn?setReturnOrder:isReceipt?setReceiptOrder:isTransfer?setTransferOrder:setCartOrder;
 const [scan,setScan]=useState(false),[scanChoice,setScanChoice]=useState(''),[torch,setTorch]=useState(false),[manual,setManual]=useState(''),[permission,requestPermission]=useCameraPermissions();
 const [phoneChoices,setPhoneChoices]=useState<string[]>([]),[pickingPhone,setPickingPhone]=useState(false);
 const editOriginal=useRef<Store['products'][number]|undefined>(undefined);
 const contactOriginal=useRef<Contact|undefined>(undefined);
 const expenseOriginal=useRef<Store['movements'][number]|undefined>(undefined);
 const debtOriginal=useRef<Debt|undefined>(undefined),paymentOriginal=useRef<Store['movements'][number]|undefined>(undefined);
 const [returningSale,setReturningSale]=useState<{sale:Store['movements'][number];all:boolean}|null>(null);
 const [activityContactId,setActivityContactId]=useState('');
 const [historyProductId,setHistoryProductId]=useState('');
 const [labelProductId,setLabelProductId]=useState('');
 const labelProduct=access==='admin'&&labelProductId?store?.products.find(p=>p.id===labelProductId&&!p.archived):undefined;
 const [contactImportOpen,setContactImportOpen]=useState(false);
 const [productImportOpen,setProductImportOpen]=useState(false);
 const [receiptSupplier,setReceiptSupplier]=useState('');
 const [receiptRevision,setReceiptRevision]=useState(0);
 const [receiptFields,setReceiptFields]=useState<ReturnType<typeof newReceiptFields>[]>([]);
 const receiptFieldLimit=useRef(100),receiptScanId=useRef<string|undefined>(undefined);
 const [receiptProducts,setReceiptProducts]=useState<Product[]>([]);
 const receiptOperation=useRef('');
 const [stockDocument,setStockDocument]=useState('');
 const [documentPrices,setDocumentPrices]=useState<{id:string;values:Record<string,{price:string;dealerPrice:string}>}>();

 const [incoming,setIncoming]=useState<IncomingTransfer[]>([]);
 const [acceptedTransfer,setAcceptedTransfer]=useState<IncomingTransfer>();
 const [peerDebt,setPeerDebt]=useState<BranchReceivable>();
 const [peerDebtError,setPeerDebtError]=useState(false);
 const [peerDebtRevision,setPeerDebtRevision]=useState(0);
 const [transferError,setTransferError]=useState('');
 const [transferHistoryOpen,setTransferHistoryOpen]=useState(false);
 const [transferPanel,setTransferPanel]=useState<'notifications'|'incoming'>();
 const transferRetryBranch=useRef<string|undefined>(undefined);

 const incomingIds=useRef(new Set<string>());
 const transfersLoading=useRef(false);
 const [editingSale,setEditingSale]=useState<Store['movements'][number]|null>(null);
 const scanTarget=useRef<'catalog'|'product'>('catalog');
 const [today,setToday]=useState(()=>day()),[notice,setNotice]=useState(''),[docBusy,setDocBusy]=useState(false);const lock=useRef(false),scanLock=useRef(false),docLock=useRef(false),operation=useRef(''),reloading=useRef(false),lastReloadAttempt=useRef(0);
 const switchingBranch=useRef(false);
 const flyRef=useRef<FlyHandle|null>(null);
 const listRef=useRef<FlatList<ScreenItem>>(null);
 const [showScrollTop,setShowScrollTop]=useState(false);
 const scrollTopShown=useRef(false);
 const SEARCH_H=66;
 const searchAnim=useRef(new Animated.Value(1)).current;
 const lastScrollY=useRef(0);
 const searchShown=useRef(true);
 function showSearch(show:boolean){
  if(searchShown.current===show)return;
  searchShown.current=show;
  Animated.timing(searchAnim,{toValue:show?1:0,duration:240,easing:Easing.bezier(0.4,0,0.2,1),useNativeDriver:false}).start();
 }
 function handleProductScroll(e:{nativeEvent:{contentOffset:{y:number}}}){
  const y=Math.max(0,e.nativeEvent.contentOffset.y);
  if(Platform.OS!=='web'){
   const diff=y-lastScrollY.current;
   if(y<=8){showSearch(true);lastScrollY.current=y;}
   else if(Math.abs(diff)>=10){showSearch(diff<0);lastScrollY.current=y;}
  }
  const showTop=y>250;
  if(scrollTopShown.current!==showTop){scrollTopShown.current=showTop;setShowScrollTop(showTop);}
 }
 function scrollToTop(){listRef.current?.scrollToOffset({offset:0,animated:true});showSearch(true);}
 useEffect(()=>{if(desktop){searchShown.current=true;searchAnim.stopAnimation();searchAnim.setValue(1);}},[desktop,searchAnim]);
 useEffect(()=>{lastScrollY.current=0;scrollTopShown.current=false;setShowScrollTop(false);searchShown.current=true;searchAnim.stopAnimation();searchAnim.setValue(1);},[page,searchAnim]);
 function resetCart(){setCart({});setCartOrder([]);setCartDiscounts({});setCartPrices({});setSalePriceTier('wholesale');}
 async function switchBranch(id:string){if(id===selectedBranchId()||busy||loading||lock.current||archiveQueue.current.size||reloading.current||switchingBranch.current)return;switchingBranch.current=true;try{const waiting=await pendingOperations();if(connection().offline||waiting.some(p=>!p.orgId||p.orgId!==id)){setToast('Сначала подключитесь и проверьте неподтверждённые операции');return;}if(form||acceptedTransfer||photoSearchOpen||contactImportOpen||productImportOpen||categoriesOpen||receiptCheckout||returnCheckout||historyProductId||labelProduct||editingSale||Object.keys(cart).length||Object.keys(returnCart).length||receiptProducts.length||Object.keys(receiptCart).length||Object.keys(transferCart).length){setToast('Сначала завершите или отмените текущую операцию и очистите корзину');return;}const previous=selectedBranchId();setBusy(true);try{await setBranch(id);setStore(await load());setPending(await pendingOperations());setPendingError('');setReceiptSupplier('');setIncoming([]);incomingIds.current.clear();setPeerDebt(undefined);setPeerDebtError(false);setAccess(role());setSelectedSale('');setSelectedDebtAccount('');setSaleContactId('');setSearch('');setPage('Главная');setToast('Филиал выбран');}catch(e){if(previous)await setBranch(previous);setToast(errorText(e));}finally{setBusy(false);}}finally{switchingBranch.current=false;}}
 const currentBranch=selectedBranchId(),transferDestination=transferPeer(currentBranch);
 const currentBranchName=currentBranch===oshBranchId?'Ош':currentBranch===karaBranchId?'Кара-Суу':branches.find(branch=>branch.id===currentBranch)?.name;
 const peerBranchId=currentBranch===karaBranchId?oshBranchId:currentBranch===oshBranchId?karaBranchId:undefined;
 const peerBranchName=transferDestination?.name??'Филиал';
 const payableBranchAccountId='payable:branch:'+peerBranchId;
 const receivableBranchAccountId='receivable:branch:'+peerBranchId;
 const manageBranchDebt=!!peerBranchId&&access==='admin';
 const showPeerDebt=page==='Долги'&&manageBranchDebt&&side==='receivable';
 const showLocalBranchDebt=page==='Долги'&&manageBranchDebt&&side==='payable';
 useEffect(()=>{
  if(Platform.OS!=='web'||!transferDestination)return;
  const url=new URL(window.location.href);
  if(url.searchParams.get('page')==='transfers'){
   setPage('Передачи');url.searchParams.delete('page');window.history.replaceState(null,'',url);
  }
  const openTransfer=(event:MessageEvent)=>{if(event.data?.type==='open-branch-transfers')setPage('Передачи');};
  navigator.serviceWorker?.addEventListener('message',openTransfer);
  return ()=>navigator.serviceWorker?.removeEventListener('message',openTransfer);
 },[transferDestination]);
 const refreshTransfers=useCallback(async()=>{
  if(!transferPeer(currentBranch)||transfersLoading.current||connection().offline)return;
  transfersLoading.current=true;
  try{
   const next=await incomingTransfers();
   if(selectedBranchId()!==currentBranch)return;
   if(next.some(transfer=>!incomingIds.current.has(transfer.id)))setToast('Новая передача товаров. Откройте «Передачи».');
   incomingIds.current=new Set(next.map(transfer=>transfer.id));
   setIncoming(next);
   setTransferError('');
  }catch(error){if(selectedBranchId()===currentBranch)setTransferError(errorText(error));}
  finally{transfersLoading.current=false;}
 },[currentBranch]);
 useEffect(()=>{
  if(!transferPeer(currentBranch))return;
  void refreshTransfers();
  const timer=setInterval(()=>{if(AppState.currentState==='active')void refreshTransfers();},60_000);
  const listener=AppState.addEventListener('change',state=>{if(state==='active')void refreshTransfers();});
  return ()=>{clearInterval(timer);listener.remove();};
 },[currentBranch,refreshTransfers]);
 useEffect(()=>{
  if(!showPeerDebt)return;
  let active=true;
  async function refresh(){
   try{
    const value=await loadBranchReceivable();
    if(active){setPeerDebt(value);setPeerDebtError(false);}
   }catch{if(active)setPeerDebtError(true);}
  }
  void refresh();
  const timer=setInterval(()=>{if(AppState.currentState==='active')void refresh();},30_000);
  return ()=>{active=false;clearInterval(timer);};
 },[currentBranch,showPeerDebt,form,pendingCount,peerDebtRevision]);
 useEffect(()=>{
  if(!showLocalBranchDebt||form||busy)return;
  const refresh=()=>{if(AppState.currentState==='active')void refreshCatalog();};
  refresh();
  const timer=setInterval(refresh,30_000);
  return ()=>clearInterval(timer);
 },[currentBranch,showLocalBranchDebt,form,busy]);
 useEffect(()=>{
  if(access!=='admin'||!transferPeer(currentBranch))return;
  let active=true;
  async function retry(){
   if(!active||selectedBranchId()!==currentBranch||connection().offline||AppState.currentState!=='active')return;
   try{
    await deliverPendingTransfers();
    if(active&&transferRetryBranch.current===currentBranch){
     transferRetryBranch.current=undefined;
     if(selectedBranchId()===currentBranch)setTransferError('');
    }
   }catch(error){
    if(active&&selectedBranchId()===currentBranch){transferRetryBranch.current=currentBranch;setTransferError(errorText(error));}
   }
  }
  void retry();
  const listener=AppState.addEventListener('change',state=>{if(state==='active')void retry();});
  const timer=setInterval(()=>{if(transferRetryBranch.current===currentBranch)void retry();},60_000);
  return ()=>{active=false;listener.remove();clearInterval(timer);};
 },[access,currentBranch]);
 useEffect(()=>{
  if(access!=='admin'||!transferPeer(currentBranch)||pendingCount||busy)return;
  let active=true,running=false;
  async function importPhotos(){
   if(!active||running||lock.current||connection().offline||AppState.currentState!=='active'||selectedBranchId()!==currentBranch)return;
   running=true;
   try{
    const transfers=await pendingAcceptedTransferPhotos();
    for(const transferId of transfers){
     if(!active||lock.current||selectedBranchId()!==currentBranch||AppState.currentState!=='active')break;
     const next=await execute({type:'branchTransferRestoreDetails',transferId,restorePhotos:true},randomUUID(),accountId);
     if(active&&!lock.current&&selectedBranchId()===currentBranch)setStore(next);
    }
   }catch(error){
    if(active)console.warn('Transfer photo import will be retried',errorText(error));
   }finally{running=false;}
  }
  void importPhotos();
  const timer=setInterval(()=>void importPhotos(),30_000);
  const listener=AppState.addEventListener('change',state=>{if(state==='active')void importPhotos();});
  return ()=>{active=false;clearInterval(timer);listener.remove();};
 },[access,currentBranch,accountId,pendingCount,busy]);
 const fail=(e:unknown)=>Alert.alert('Не удалось выполнить',errorText(e));
 async function reload(automatic=false){const now=Date.now();if(reloading.current||switchingBranch.current||lock.current||archiveQueue.current.size||(automatic&&now-lastReloadAttempt.current<30000))return;lastReloadAttempt.current=now;reloading.current=true;if(!automatic)setLoading(true);try{setPending(await pendingOperations());const available=await initializeBranch();setBranches(available);setStore(await load());setAccess(role());setPending(await pendingOperations());setLoadError('');}catch(e){setLoadError(errorText(e));}finally{reloading.current=false;setLoading(false);}}
 async function refreshCatalog(onOpen=false){
  const now=Date.now();
  if(!currentBranch||reloading.current||switchingBranch.current||lock.current||archiveQueue.current.size||(!onOpen&&now-lastReloadAttempt.current<30000))return;
  lastReloadAttempt.current=now;
  reloading.current=true;
  try{
   setStore(await load());
   setAccess(role());
  }catch(error){
   if(onOpen)setToast(errorText(error));
  }finally{reloading.current=false;}
 }
 useEffect(()=>{void reload();const listener=AppState.addEventListener('change',s=>{if(s==='active'){setToday(day());void reload(true);}});return ()=>listener.remove();},[]);
 const photoIndex=useMemo(()=>createPhotoIndex(accountId,currentBranch),[accountId,currentBranch]);
 const photoSearchProducts=useMemo(()=>store?.products.filter(p=>isReturn||!p.archived)??[],[store?.products,isReturn]);
 const catalogScreen=['Товары','Продажи','Возврат','Приёмка','Передачи'].includes(page);
 useEffect(()=>{
  if(!currentBranch||!catalogScreen||form||busy)return;
  const sync=()=>{
   if(Platform.OS==='web'?document.visibilityState==='hidden':AppState.currentState!=='active')return;
   void refreshCatalog();
  };
  sync();
  const timer=setInterval(sync,60_000);
  if(Platform.OS==='web')document.addEventListener('visibilitychange',sync);
  return()=>{
   clearInterval(timer);
   if(Platform.OS==='web')document.removeEventListener('visibilitychange',sync);
  };
 },[currentBranch,catalogScreen,form,busy]);
 useEffect(()=>{if(confirmedStore)reconcile(confirmedStore).catch(()=>setNotice('Не удалось обновить локальные уведомления. Проверьте разрешение в разделе «Бот».'));},[confirmedStore]);
 useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(''),3000);return ()=>clearTimeout(t);},[toast]);
 useEffect(()=>{if(!cartPopup)return;const t=setTimeout(()=>setCartPopup(null),2600);return ()=>clearTimeout(t);},[cartPopup]);
 useEffect(()=>{const sub=BackHandler.addEventListener('hardwareBackPress',()=>{if(form){if(!busy)setForm(null);return true;}if(page!=='Главная'){setPage('Главная');return true;}return false;});return()=>sub.remove();},[form,page,busy]);
 function setSearch(value:string){setExactScan('');setPhotoProductId('');updateSearch(value);}
 const pageHistory=useRef<Page[]>([]);
 const pageSnapshots=useRef<(HTMLElement|null)[]>([]);
 function goBack(){pageSnapshots.current.pop();const previous=pageHistory.current.pop()||'Главная';setSearch('');setPage(previous);lastScrollY.current=0;showSearch(true);searchAnim.setValue(1);}
 function navigate(p:Page){if(['Отчёты','Сотрудники','Копии','WhatsApp','Поставщики','Приёмка','Журнал операций'].includes(p)&&access!=='admin'){setToast('Отчёты доступны только администратору');return;}if(p!==page){pageHistory.current=[...pageHistory.current.slice(-4),page];if(Platform.OS==='web'&&!desktop){const current=document.getElementById('mobipart-swipe-screen');pageSnapshots.current=[...pageSnapshots.current.slice(-4),current?current.cloneNode(true) as HTMLElement:null];}else pageSnapshots.current=[...pageSnapshots.current.slice(-4),null];}setSearch('');setPage(p);lastScrollY.current=0;showSearch(true);searchAnim.setValue(1);}
 useEffect(()=>{
  if(Platform.OS!=='web'||desktop||page==='Главная')return;
  let start:{x:number;y:number;time:number}|null=null;
  let screen:HTMLElement|null=null,overlay:HTMLElement|null=null,preview:HTMLElement|null=null;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let originalStyle:{transform:string;transition:string;boxShadow:string;willChange:string;position:string;zIndex:string;backgroundColor:string}|null=null;
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cleanup=()=>{
   if(timer)clearTimeout(timer);
   timer=undefined;
   overlay?.remove();
   if(screen&&originalStyle)Object.assign(screen.style,originalStyle);
   start=null;screen=null;overlay=null;preview=null;originalStyle=null;
  };
  const touchStart=(event:TouchEvent)=>{
   if(timer)return;
   if(event.touches.length!==1){cleanup();return;}
   start=null;
   if(form||returnCheckout||scan||scanChoice||photoPreview||photoSearchOpen||selectedSale||selectedDebtAccount||lowStockOpen||document.querySelector('[aria-modal="true"]'))return;
   if(event.target instanceof Element&&event.target.closest('input,textarea,select,[contenteditable="true"]'))return;
   const touch=event.touches[0];
   if(touch.clientX<=30)start={x:touch.clientX,y:touch.clientY,time:event.timeStamp};
  };
  const touchMove=(event:TouchEvent)=>{
   if(!start||timer)return;
   if(event.touches.length!==1){cleanup();return;}
   const touch=event.touches[0],dx=touch.clientX-start.x,dy=Math.abs(touch.clientY-start.y);
   if(!screen){
    if(dy>=10&&dy>dx||dx<-8){start=null;return;}
    if(dx<8||dx<=dy*1.5)return;
    screen=document.getElementById('mobipart-swipe-screen');
    if(!screen){start=null;return;}
    const {transform,transition,boxShadow,willChange,position,zIndex,backgroundColor}=screen.style;
    originalStyle={transform,transition,boxShadow,willChange,position,zIndex,backgroundColor};
    if(!reducedMotion){
     const snapshot=pageSnapshots.current[pageSnapshots.current.length-1];
     overlay=document.createElement('div');
     overlay.setAttribute('aria-hidden','true');
     overlay.setAttribute('inert','');
     const bounds=screen.getBoundingClientRect();
     Object.assign(overlay.style,{position:'fixed',top:bounds.top+'px',left:bounds.left+'px',width:bounds.width+'px',height:bounds.height+'px',overflow:'hidden',pointerEvents:'none',zIndex:'9998',backgroundColor:C.bg});
     if(snapshot){
      preview=snapshot.cloneNode(true) as HTMLElement;
      preview.removeAttribute('id');
      preview.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
      Object.assign(preview.style,{height:'100%',width:'100%',transform:'translateX(-18%)'});
      overlay.appendChild(preview);
     }
     document.body.appendChild(overlay);
     Object.assign(screen.style,{position:'relative',zIndex:'9999',willChange:'transform',transition:'none',backgroundColor:C.bg});
    }
   }
   if(event.cancelable)event.preventDefault();
   if(reducedMotion)return;
   const distance=Math.max(0,Math.min(window.innerWidth,dx));
   screen.style.transform='translate3d('+distance+'px,0,0)';
   screen.style.boxShadow=distance>0?'-8px 0 22px rgba(0,0,0,.16)':'none';
   if(preview)preview.style.transform='translateX('+(-18+18*distance/window.innerWidth)+'%)';
  };
  function settle(accept:boolean){
   start=null;
   if(!screen){cleanup();return;}
   if(reducedMotion){if(accept)goBack();cleanup();return;}
   const duration=accept?190:220;
   const transition='transform '+duration+'ms cubic-bezier(.2,.75,.25,1)';
   screen.style.transition=transition;
   screen.style.transform=accept?'translateX(100%)':'translateX(0)';
   if(preview){preview.style.transition=transition;preview.style.transform=accept?'translateX(0)':'translateX(-18%)';}
   timer=setTimeout(()=>{if(accept)goBack();cleanup();},duration);
  }
  const touchEnd=(event:TouchEvent)=>{
   if(!start||event.changedTouches.length!==1)return;
   const touch=event.changedTouches[0],dx=touch.clientX-start.x,dy=Math.abs(touch.clientY-start.y);
   const quick=dx>=48&&event.timeStamp-start.time<=180;
   settle(dx>dy*1.5&&(quick||dx>=Math.min(110,window.innerWidth*.29)));
  };
  const cancel=()=>{if(!timer)settle(false);};
  window.addEventListener('touchstart',touchStart,{passive:true});
  window.addEventListener('touchmove',touchMove,{passive:false});
  window.addEventListener('touchend',touchEnd,{passive:true});
  window.addEventListener('touchcancel',cancel,{passive:true});
  return()=>{
   window.removeEventListener('touchstart',touchStart);window.removeEventListener('touchmove',touchMove);
   window.removeEventListener('touchend',touchEnd);window.removeEventListener('touchcancel',cancel);cleanup();
  };
 },[desktop,page,form,returnCheckout,scan,scanChoice,photoPreview,photoSearchOpen,selectedSale,selectedDebtAccount,lowStockOpen,C.bg]);
 useEffect(()=>{
  if(!desktop||!store||!searchPreferenceReady||!searchAutofocus||(!isCounter&&page!=='Товары'))return;
  const frame=requestAnimationFrame(()=>{
   const focused=document.activeElement;
   if((focused&&focused.matches('input,textarea,select,[contenteditable="true"]'))||document.querySelector('[aria-modal="true"]'))return;
   productSearchRef.current?.focus();
  });
  return()=>cancelAnimationFrame(frame);
 },[desktop,!!store,searchPreferenceReady,searchAutofocus,isCounter,page]);
 useEffect(()=>{if(Platform.OS!=='web')return;const handler=(e:KeyboardEvent)=>{if(form||returnCheckout||scan||scanChoice||photoPreview||photoSearchOpen||selectedSale||selectedDebtAccount||lowStockOpen||document.querySelector('[aria-modal="true"]'))return;const typing=(e.target as HTMLElement)?.matches('input,textarea,[contenteditable="true"]');if(e.key==='F2'&&!typing){e.preventDefault();navigate('Продажи');}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&(isCounter||page==='Товары')){e.preventDefault();document.querySelector<HTMLInputElement>('input[aria-label="Поиск товаров"]')?.focus();}};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);},[form,returnCheckout,scan,scanChoice,selectedSale,lowStockOpen,isCounter,page,access,photoPreview,photoSearchOpen]);
 const open=useCallback((f:Form,defaults:Record<string,string>={})=>{if(connection().offline){setToast('Нет связи. Нажмите «Обновить» после подключения интернета.');return;}if(pendingCount){setToast('Сначала проверьте неподтверждённую операцию сверху.');return;}if(f==='productEdit')editOriginal.current=store?.products.find(p=>p.id===defaults.productId);const client=f==='checkout'?store?.contacts.find(c=>c.id===saleContactId&&!c.archived):undefined;setValues({documentEnabled:'true',paid:'0',qty:'1',cost:'0',minimum:'3',due:today,dueTime:'09:00',side,category:f==='expense'?'':'Прочее',date:today,unit:'шт.',paymentMethod:'cash',...(client?{contactId:client.id,customerName:client.name}:{}),...(f==='checkout'&&editingSale?{documentEnabled:String(editingSale.documentEnabled!==false),paid:String(editingSale.cash/100),paymentMethod:editingSale.paymentMethod||'cash',discountPercent:String((editingSale.discountPercent||0)/100),contactId:store?.debts.find(d=>d.id===editingSale.debtId)?.contactId||editingSale.contactId||'',customerName:editingSale.customerName||'',due:store?.debts.find(d=>d.id===editingSale.debtId)?.due||today,dueTime:store?.debts.find(d=>d.id===editingSale.debtId)?.dueTime||'09:00'}:{}),...defaults});setDraftId('');setPhoneChoices([]);setError('');operation.current=randomUUID();setForm(f);},[pendingCount,store,today,side,saleContactId,editingSale]);
 function v(k:string){return values[k]||'';}function change(k:string,value:string){setValues(s=>({...s,[k]:value}));}
 async function chooseDeviceContact(){
  if(pickingPhone)return;
 setPickingPhone(true);setError('');
 try{
   if(Platform.OS==='android'){
    const permission=await requestContactsPermissionsAsync();
    if(!permission.granted){setError('Разрешите доступ к контактам телефона в настройках приложения.');return;}
   }
   const selected=await DeviceContact.presentPicker();
   if(!selected)return;
   const [name,phones]=await Promise.all([selected.getFullName(),selected.getPhones()]);
   const numbers=[...new Set(phones.map(p=>phoneFromDevice(p.number||'')).filter(Boolean))];
   setValues(s=>({...s,name:name.trim()||s.name,phone:numbers.length===1?numbers[0]:''}));
   setPhoneChoices(numbers.length>1?numbers:[]);
   if(!numbers.length)setError('У контакта нет номера телефона. Введите номер вручную.');
  }catch(e){setError(e instanceof Error?e.message:String(e));}
  finally{setPickingPhone(false);}
 }
 function changeSalePriceTier(tier:SalePriceTier){
  if(tier===salePriceTier||busy||pendingCount)return;
  const total=cartRows.reduce((sum,row)=>sum+(saleCatalogPrice({price:row.catalogPrice,dealerPrice:row.product.dealerPrice},tier)??0)*row.qty,0);
  setSalePriceTier(tier);
  setCartPrices({});
  setCartDiscounts({});
  setValues(current=>({...current,discountPercent:'0',...(checkoutTotal>0&&paidNow===checkoutTotal?{paid:String(total/100)}:{})}));
 }
 function changeSalePrice(id:string,raw:string){
  const row=cartRows.find(item=>item.product.id===id);if(!row)return;
  setCartPrices(current=>({...current,[id]:raw}));
  let price=row.basePrice??0;
  try{price=unitSalePrice(raw,row.basePrice);}catch{}
  const raised=price!==row.catalogPrice;
  if(raised)setCartDiscounts(current=>({...current,[id]:''}));
  const total=cartTotal-(row.product.price*row.qty-row.discount)+(price*row.qty-(raised?0:row.discount));
  setValues(current=>({...current,discountPercent:'0',...(checkoutTotal>0&&paidNow===checkoutTotal?{paid:String(Math.max(0,total)/100)}:{})}));
 }
 function changeProductDiscount(id:string,raw:string){
 if(cartRows.some(row=>row.product.id===id&&row.priceRaised))return;
 const next={...cartDiscounts,[id]:raw};setCartDiscounts(next);
 let total=cartSubtotal;try{total-=cartRows.reduce((sum,row)=>sum+discountAmount(row.product.price*row.qty,next[row.product.id]||'0'),0);}catch{}
 setValues(s=>({...s,discountPercent:'0',...(checkoutTotal>0&&paidNow===checkoutTotal?{paid:String(Math.max(0,total)/100)}:{})}));
 }
 const [slowWrites,setSlowWrites]=useState(0);
 const executeWithFeedback=useCallback(async(command:Command,id:string)=>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  let visible=false;
  try{
   return await execute(command,id,undefined,()=>{
    timer=setTimeout(()=>{visible=true;setSlowWrites(count=>count+1);},1500);
   });
  }finally{
   if(timer!==undefined)clearTimeout(timer);
   if(visible)setSlowWrites(count=>count-1);
  }
 },[]);
 const commit=useCallback(async(command:Command,close=true,explicitId?:string)=>{if(lock.current)return false;lock.current=true;setBusy(true);setError('');try{const opId=explicitId||(operation.current||randomUUID());const next=await executeWithFeedback(command,opId);setStore(next);setPending([]);setPendingError('');setAccess(role());if(close){setForm(null);setDraftId('');}setToast('Сохранено в Supabase');if(command.type==='draftSave'){if(Object.keys(command.cart).length)resetCart();setToast('Черновик сохранён');}if(command.type==='accountPayment')setToast('Оплата сохранена');if(command.type==='branchDebtOpening')setToast('Начальный долг отправлен на подтверждение');if(command.type==='branchDebtOpeningAccept')setToast('Начальный долг принят');if(command.type==='branchDebtPaymentRequest')setToast('Заявка отправлена во второй филиал');if(command.type==='branchDebtPaymentDecision'){setPeerDebtRevision(value=>value+1);setToast(command.accept?'Оплата подтверждена':'Заявка отклонена');}if(command.type==='accountPaymentVoid')setToast('Общая оплата аннулирована');if(command.type==='expenseCategories')setToast('Категории расходов сохранены');if(command.type==='expenseVoid')setToast('Расход удалён из отчёта');if(command.type==='contactImport')setToast('Импорт контактов завершён');if(command.type==='contactDelete')setSaleContactId(current=>current===command.contactId?'':current);if(command.type==='saleReturn'){
   setReturningSale(null);setStockDocument(opId);setToast('Возврат сохранён: склад, долг и прибыль пересчитаны');
  }
  if(command.type==='supplierReceipt'){setReceiptProducts([]);setReceiptCostEdits({});receiptOperation.current='';}
  if(command.type==='supplierReceipt'||command.type==='branchTransferAccept'||command.type==='branchTransferSend')setStockDocument(opId);
  if(command.type==='branchTransferSend')sendTransferInBackground();
  if(command.type==='branchTransferAccept')setIncoming(current=>current.filter(item=>item.id!==command.transferId));if(command.type==='sale'||command.type==='saleUpdate'){setSaleContactId('');setEditingSale(null);resetCart();const savedSale=next?.movements.find(m=>m.id===(command.type==='saleUpdate'?command.saleId:opId));const showDocument=!!savedSale&&hasSaleDocument(savedSale);setSelectedSale(showDocument?savedSale.id:'');setPage(showDocument?'Документы':'Продажи');setToast(showDocument?'Продажа сохранена':'Продажа сохранена без документа A4');}return true;}catch(e){setError(errorText(e));setPending(await pendingOperations());if(!close)fail(e);return false;}finally{lock.current=false;setBusy(false);}},[executeWithFeedback]);
 async function recoverPending(automatic=false){
  if(lock.current||reloading.current||switchingBranch.current||archiveQueue.current.size)return;lock.current=true;setBusy(true);setPendingError('');
  try{const waiting=await pendingOperations();const next=await retryPending();setStore(next);setAccess(role());if(waiting.some(p=>JSON.parse(p.body).type!=='expenseCategories')){setForm(null);setDraftId('');}else setError('');if(waiting.some(p=>p.id===receiptOperation.current)){setReceiptProducts([]);setReceiptCart({});setReceiptOrder([]);setReceiptCostEdits({});setReceiptCheckout(false);setReceiptRevision(current=>current+1);setStockDocument(receiptOperation.current);receiptOperation.current='';}if(waiting.some(p=>JSON.parse(p.body).type==='contactImport'))setContactImportOpen(false);if(waiting.some(p=>JSON.parse(p.body).type==='productImport'))setProductImportOpen(false);
   const transfer=waiting.find(p=>['branchTransferSend','branchTransferAccept','branchTransferRestoreDetails'].includes(JSON.parse(p.body).type));
   if(transfer){
    const command=JSON.parse(transfer.body);
    if(command.type==='branchTransferRestoreDetails')setAcceptedTransfer(undefined);else setStockDocument(transfer.id);
    if(command.type==='branchTransferSend'){
     if(command.returnOf)setTransferHistoryOpen(false);
     else{setTransferCart({});setTransferOrder([]);setTransferPrices({});setTransferTier('wholesale');setTransferOnCredit(true);setTransferCheckout(false);}
     sendTransferInBackground();
    }else if(command.type==='branchTransferAccept')setIncoming(current=>current.filter(item=>item.id!==command.transferId));
   }
   const savedReturn=waiting.find(p=>JSON.parse(p.body).type==='saleReturn');if(savedReturn){if(savedReturn.id===returnCartOperation.current){returnCartOperation.current='';setReturnCheckout(false);setReturnCart({});setReturnOrder([]);}setReturningSale(null);setStockDocument(savedReturn.id);}if(waiting.some(p=>{const command=JSON.parse(p.body);return command.type==='draftSave'&&Object.keys(command.cart||{}).length;}))resetCart();const sale=waiting.find(p=>['sale','saleUpdate'].includes(JSON.parse(p.body).type));if(sale){const command=JSON.parse(sale.body);setSaleContactId('');setEditingSale(null);resetCart();const savedSale=next?.movements.find(m=>m.id===(command.type==='saleUpdate'?command.saleId:sale.id));const showDocument=!!savedSale&&hasSaleDocument(savedSale);setSelectedSale(showDocument?savedSale.id:'');setPage(showDocument?'Документы':'Продажи');}setToast('Сохранение проверено');}
  catch(e){
   const reason=errorText(e);
   const message=/fetch|network|timeout|connection/i.test(reason)?'Сервер пока не ответил. Повторите проверку после подключения.':reason;
   setPendingError(message);
   if(!automatic)fail(Error(message));else setToast(message);
  }finally{try{setPending(await pendingOperations());}catch{}lock.current=false;setBusy(false);}
 }
 const pendingKey=pending.map(item=>item.id).join('|');
 const pendingForCurrentBranch=pendingCount>0&&pending.every(item=>item.orgId===currentBranch&&item.orgId!==null);
 useEffect(()=>{
  if(!confirmedStore||busy||!pendingForCurrentBranch)return;
  const attempt=()=>{
   if(lock.current||reloading.current||switchingBranch.current||archiveQueue.current.size||
      (Platform.OS==='web'?(!navigator.onLine||document.visibilityState==='hidden'):AppState.currentState!=='active'))return;
   automaticPendingKey.current=pendingKey;
   void recoverPending(true);
  };
  const timer=automaticPendingKey.current===pendingKey?undefined:setTimeout(attempt,1600);
  let resumeTimer:ReturnType<typeof setTimeout>|undefined;
  const resume=()=>{clearTimeout(resumeTimer);resumeTimer=setTimeout(attempt,1600);};
  const subscription=Platform.OS==='web'?undefined:AppState.addEventListener('change',state=>{if(state==='active')resume();});
  if(Platform.OS==='web')window.addEventListener('online',resume);
  return ()=>{clearTimeout(timer);clearTimeout(resumeTimer);subscription?.remove();if(Platform.OS==='web')window.removeEventListener('online',resume);};
 },[!!confirmedStore,busy,pendingKey,pendingForCurrentBranch,currentBranch]);
 const pendingList=pendingCount>0&&<Card>
  <Title>Ожидают подтверждения</Title>
  {pending.map(item=>{
   const info=describePendingOperation(item.body,item.orgId===currentBranch?confirmedStore:null,format);
   const branchName=branches.find(branch=>branch.id===item.orgId)?.name;
   const created=item.createdAt?new Date(item.createdAt):undefined;
   const date=created&&Number.isFinite(created.getTime())?created.toLocaleString('ru-RU',{timeZone:'Asia/Bishkek'}):undefined;
   return <Row key={item.id} title={info.title} sub={[info.detail,branchName,date].filter(Boolean).join(' · ')}/>;
  })}
  <Label>{pendingForCurrentBranch?'Проверка отправит тот же запрос без повторного списания.':pending.some(item=>!item.orgId)?'У старой операции не указан филиал. Обратитесь к администратору.':'Откройте филиал, в котором была создана операция.'}</Label>
  {!!pendingError&&<Text accessibilityRole="alert" style={styles.error}>{pendingError}</Text>}
  {pendingForCurrentBranch&&<Button disabled={busy} title={busy?'Проверяем…':'Проверить сохранение'} onPress={()=>void recoverPending()}/>}
 </Card>;
 function changeReceiptField(id:string,key:string,value:string){setReceiptFields(current=>current.map(row=>row.id===id?{...row,values:{...row.values,[key]:value}}:row));}
 async function choosePhoto(camera:boolean,receiptId?:string){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{const uri=await pickPhoto(camera);if(uri){if(receiptId)changeReceiptField(receiptId,'photoUri',uri);else change('photoUri',uri);}}catch(e){setError(e instanceof Error?e.message:String(e));}finally{lock.current=false;setBusy(false);}}
 function productPrice(v:(key:string)=>string,key:'price'|'cost'|'dealerPrice'){
  if(v('priceCurrency')==='USD'&&v(key+'USDSet'))return toSom(money(v(key+'USD').trim()||'0'),store?.dollarRate??0);
  return money(v(key).trim()||'0');
 }
 function newProduct(id:string,v:(key:string)=>string):Product{return {id,name:v('name'),code:v('code').trim(),article:v('article').trim(),category:v('category').trim()||'Прочее',price:productPrice(v,'price'),dealerPrice:productPrice(v,'dealerPrice'),cost:access==='admin'?productPrice(v,'cost'):0,stock:Number(v('qty')),minimum:Number(v('minimum')),unit:v('unit'),photoUri:v('photoUri')||undefined};}
 function submit(){if(lock.current)return;try{
 if(form==='receiptProduct'){
  const products=receiptFields.map((row,index)=>{
   try{const product=newProduct(row.id,key=>row.values[key]||'');
    if(product.stock<1)throw Error('Укажите количество от 1.');
    apply(empty(),{type:'product',product},row.id,new Date().toISOString());
    return product;
   }catch(e){throw Error('Товар '+(index+1)+'. '+(e instanceof Error?e.message:String(e)));}
  });
  setReceiptProducts(current=>[...current,...products]);setForm(null);return;
 }
 let c:Command;
 if(form==='product')c={type:'product',product:newProduct(operation.current,v)};
 else if(form==='productEdit'&&access!=='admin'){
  const original=editOriginal.current;
  if(!original||original.archived)throw Error('Откройте товар заново.');
  const code=v('code').trim(),photoUri=v('photoUri');
  if(code===original.code&&photoUri===(original.photoUri||'')){setForm(null);return;}
  c={type:'productMedia',productId:original.id,
   ...(code!==original.code?{code,expectedCode:original.code}:{}),
   ...(photoUri&&photoUri!==original.photoUri?{photoUri,expectedPhotoUri:original.photoUri??null}:{})};
 }
 else if(form==='productEdit'){c={type:'productUpdate',expectedProduct:editOriginal.current,product:{id:v('productId'),name:v('name'),code:v('code').trim(),article:v('article').trim(),category:v('category').trim()||'Прочее',price:productPrice(v,'price'),dealerPrice:productPrice(v,'dealerPrice'),cost:productPrice(v,'cost'),stock:Number(v('qty')),minimum:Number(v('minimum')),unit:v('unit'),photoUri:v('photoUri')||undefined}};}
 else if(form==='photo')c={type:'productPhoto',productId:v('productId'),photoUri:v('photoUri')||undefined};
 else if(form==='contactEdit'){if(!contactOriginal.current)throw Error('Откройте контакт заново');c={type:'contactUpdate',expectedContact:contactOriginal.current,contact:{id:contactOriginal.current.id,name:v('name'),phone:v('phone').replace(/[\s()-]/g,''),note:v('note')}};}
 else if(form==='contact')c={type:'contact',contact:{id:operation.current,name:v('name'),phone:v('phone').replace(/[\s()-]/g,''),note:v('note')}};
 else if(form==='expense'){if(!store||!expenseCategoryNames(store).includes(v('category')))throw Error('Выберите категорию расхода.');c={type:'expense',amount:money(v('amount')),category:v('category'),note:v('note'),date:v('date')};}
 else if(form==='expenseEdit'){if(access!=='admin'||!expenseOriginal.current)throw Error('Откройте расход заново');if(!store||v('category')!==expenseOriginal.current.category&&!expenseCategoryNames(store).includes(v('category')))throw Error('Выберите категорию расхода.');c={type:'expenseUpdate',expenseId:expenseOriginal.current.id,expectedMovement:expenseOriginal.current,amount:money(v('amount')),category:v('category'),note:v('note'),date:v('date')};}
 else if(form==='branchDebtOpening'){
  const amount=money(v('amount'));
  if(amount<=0)throw Error('Укажите положительную сумму начального долга.');
  c={type:'branchDebtOpening',amount,note:v('note').trim()};
 }
 else if(form==='debt')c={type:'debt',contactId:v('contactId'),customerName:v('customerName').trim(),side:v('side') as Debt['side'],amount:money(v('amount')),due:v('due'),dueTime:v('dueTime')};
 else if(form==='debtEdit'){if(!debtOriginal.current)throw Error('Откройте долг заново');c={type:'debtUpdate',debtId:debtOriginal.current.id,expectedDebt:debtOriginal.current,contactId:v('contactId'),customerName:v('customerName').trim(),amount:money(v('amount')),due:v('due'),dueTime:v('dueTime')};}
 else if(form==='accountPayment'){
  const payment={amount:money(v('amount')),note:v('note').trim(),paymentMethod:v('paymentMethod') as 'cash'|'transfer'};
  c=manageBranchDebt&&v('accountId')===payableBranchAccountId
   ?{type:'branchDebtPaymentRequest',...payment}
   :{type:'accountPayment',accountId:v('accountId'),...payment};
 }
 else if(form==='payment')c={type:'payment',debtId:v('debtId'),amount:money(v('amount')),paymentMethod:v('paymentMethod') as 'cash'|'transfer'};
 else if(form==='paymentEdit'){if(!paymentOriginal.current)throw Error('Откройте платёж заново');c={type:'paymentUpdate',paymentId:paymentOriginal.current.id,expectedMovement:paymentOriginal.current,amount:money(v('amount')),paymentMethod:v('paymentMethod') as 'cash'|'transfer'};}
 else if(form==='purchase'){const qty=Number(v('qty')),cost=money(v('cost'));c={type:'purchase',productId:v('productId'),qty,cost,paid:qty*cost,contactId:'',due:today};}
 else {const client=saleCustomer(store?.contacts||[],v('contactId'),v('customerName'));c={type:'sale',documentCurrency:currentDocumentCurrency,documentEnabled:v('documentEnabled')!=='false',sellerEmail:email,expectedTotal:checkoutTotal,lines:cartRows.map(({product,qty,discountPercent:raw,priceError,priceRaised})=>{if(priceError)throw Error(product.name+': '+priceError);discountAmount(product.price*qty,raw||'0');return {productId:product.id,qty,...(priceRaised?{price:product.price}:{}),...(!discountPercent&&raw?{discountPercent:money(raw)}:{})};}),discount:checkoutDiscount,...(discountPercent?{discountPercent}:{}),paid:money(v('paid')),paymentMethod:v('paymentMethod') as 'cash'|'transfer',...client,due:v('due'),dueTime:v('dueTime')};}
 if((c.type==='sale'||c.type==='payment')&&draftId)c={...c,draftId};
 if(c.type==='sale'&&editingSale)c={type:'saleUpdate',saleId:editingSale.id,expectedMovement:editingSale,sale:c};
 void commit(c);
 }catch(e){setError(e instanceof Error?e.message:String(e));}}
async function saveDraft(choice:'payment'|'receipt'){
  if((form==='checkout'&&editingSale)||lock.current)return;
  const kind=form==='payment'?'payment':choice;
  const allowed=['paid','amount','debtId','paymentMethod','discountPercent','contactId','customerName','due','dueTime','documentEnabled'];
  const draftValues=Object.fromEntries(Object.entries(values).filter(([key])=>allowed.includes(key)));
  if(form==='checkout'){draftValues.documentEnabled=String(kind==='receipt');if(salePriceTier==='dealer')draftValues.salePriceTier=salePriceTier;for(const [id,raw] of Object.entries(cartDiscounts))if(cart[id])draftValues['lineDiscount:'+id]=raw;for(const [id,raw] of Object.entries(cartPrices))if(cart[id]&&raw.trim())draftValues['linePrice:'+id]=raw;}
  const original=store?.drafts?.find(d=>d.id===draftId);
  if(draftId&&!original){setError('Черновик удалён или срок хранения истёк');return;}
  await commit({type:'draftSave',...(original?{draftId:original.id,expectedDraft:original}:{}),kind:original?.kind||kind,values:draftValues,cart:form==='checkout'?cart:{}});
 }
 function resumeDraft(d:NonNullable<Store['drafts']>[number]){
  if(Date.parse(d.expiresAt)<=Date.now()){setToast('Срок черновика истёк');return false;}
  if(connection().offline||pendingCount){setToast('Подключитесь к интернету и проверьте операции');return false;}
  const payment=!!d.values.debtId;
  if(!payment){setEditingSale(null);setSalePriceTier(d.values.salePriceTier==='dealer'?'dealer':'wholesale');setCartDiscounts(Object.fromEntries(Object.entries(d.values).filter(([key])=>key.startsWith('lineDiscount:')).map(([key,raw])=>[key.slice(13),raw])));setCartPrices(Object.fromEntries(Object.entries(d.values).filter(([key])=>key.startsWith('linePrice:')).map(([key,raw])=>[key.slice(10),raw])));setCart(d.cart);setCartOrder(Object.keys(d.cart).reverse());navigate('Продажи');}
  open(payment?'payment':'checkout',d.values);setDraftId(d.id);return true;
 }
 useEffect(()=>{
  if(Platform.OS!=='web'||page!=='Товары'||trashView||!store||form||scan||scanChoice||photoPreview||photoSearchOpen||loading||busy)return;
  const scanner=keyboardScanner(code=>{
   if(document.querySelector('[aria-modal="true"]'))return;
   const matches=store.products.filter(product=>!product.archived&&product.code===code);
   setProductCategory('');showSearch(true);listRef.current?.scrollToOffset({offset:0,animated:false});
   if(matches.length){setSearch(code);setExactScan(code);}
   else {setSearch('');open('product',{code,name:''});}
  });
  const onKey=(event:KeyboardEvent)=>{
   const target=event.target instanceof Element?event.target:null;
   if(document.querySelector('[aria-modal="true"]')||target?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')){scanner.reset();return;}
   if(scanner.keyDown(event,true))event.preventDefault();
  };
  const reset=()=>scanner.reset();
  window.addEventListener('keydown',onKey,true);window.addEventListener('blur',reset);document.addEventListener('focusin',reset);
  return ()=>{scanner.reset();window.removeEventListener('keydown',onKey,true);window.removeEventListener('blur',reset);document.removeEventListener('focusin',reset);};
 },[page,trashView,store,form,scan,scanChoice,photoPreview,photoSearchOpen,loading,busy,open]);
 function startScan(target:'catalog'|'product'='catalog',receiptId?:string){scanTarget.current=target;receiptScanId.current=receiptId;scanLock.current=false;setManual('');setTorch(false);setScanChoice('');setScan(true);}
 function scanned(raw:string){
  const code=raw.trim();if(scanLock.current||!code)return;scanLock.current=true;setScan(false);
  if(code.length>512){if(scanTarget.current==='product')setError('Код слишком длинный. Можно сохранить товар без кода.');else Alert.alert('Код слишком длинный','Добавьте товар вручную.');return;}
  if(scanTarget.current==='product'){
   if(receiptScanId.current)changeReceiptField(receiptScanId.current,'code',code);else change('code',code);setError('');return;
  }
  const matches=store?.products.filter(p=>p.code===code&&(isReturn||!p.archived))||[];
  if(!matches.length){if(isReturn)setToast('Товар с этим кодом не найден');else if(isTransfer)setToast('Товар с этим кодом не найден');else if(isReceipt){receiptFieldLimit.current=Math.max(1,100-receiptRows.length);const row=newReceiptFields();row.values.code=code;setReceiptFields([row]);open('receiptProduct');}else open('product',{code,name:''});return;}
  if(isCounter&&matches.length===1){chooseScannedProduct(matches[0]);return;}
  setScanChoice(code);
 }
 function chooseScannedProduct(p:Store['products'][number]){
  setScanChoice('');
  if(isCounter){
   if(!isReturn&&!isReceipt&&(productById.get(p.id)?.stock||0)<=(activeCart[p.id]||0)){Alert.alert('Нет остатка','Все доступные единицы уже в корзине.');return;}
   addProduct(p.id);
  }else{setPage('Товары');setProductCategory('');setSearch(p.code);}
 }
 const input=(k:string,label:string,numeric=false)=><Field key={k} label={label} value={v(k)} onChange={x=>change(k,x)} numeric={numeric}/>;
 const contacts=(optional=false)=> <View style={{gap:8}}><Label>{form==='checkout'?'Клиент для продажи и долга':form==='debt'&&v('side')==='payable'?'Контакт, которому мы должны':'Клиент'}</Label>{!store?.contacts.some(c=>!c.archived)&&<Label>Можно добавить контакт в разделе «Ещё → Контакты» или указать имя ниже.</Label>}<ScrollView horizontal keyboardShouldPersistTaps="handled">{optional&&<Pressable accessibilityRole="button" style={[styles.chip,!v('contactId')&&styles.chipActive]} onPress={()=>{setValues(s=>({...s,contactId:'',customerName:''}));if(form==='checkout')setSaleContactId('');}}><Text style={{color:!v('contactId')?C.onAccent:C.ink}}>Без клиента из базы</Text></Pressable>}{store?.contacts.filter(c=>!c.archived).map(c=><Pressable accessibilityRole="button" accessibilityState={{selected:v('contactId')===c.id}} key={c.id} style={[styles.chip,v('contactId')===c.id&&styles.chipActive]} onPress={()=>{setValues(s=>({...s,contactId:c.id,customerName:c.name}));if(form==='checkout')setSaleContactId(c.id);}}><Text style={{color:v('contactId')===c.id?C.onAccent:C.ink}}>{c.name}</Text></Pressable>)}</ScrollView>{!!v('contactId')&&<Label>Выбран: {store?.contacts.find(c=>c.id===v('contactId'))?.name} · {store?.contacts.find(c=>c.id===v('contactId'))?.phone}</Label>}</View>;

 const deferredSearch=useDeferredValue(search),deferredDocumentSearch=useDeferredValue(documentSearch);
 const saleCustomerMissing=form==='checkout'&&!v('contactId')&&!v('customerName').trim();
 const snapshot=store||EMPTY_STORE;
 const duplicateProducts=values.code?.trim()?snapshot.products.filter(p=>p.code===values.code.trim()&&p.id!==values.productId&&!p.archived):[];
 const scanMatches=scanChoice?snapshot.products.filter(p=>p.code===scanChoice&&(isReturn||!p.archived)):[];
 const {since:reportSince,until:reportUntil}=period==='custom'&&customReportRange?customReportRange:reportPeriodBounds(period==='custom'?'week':period,today,today);
 const reportMonthly=period==='year'||Date.parse(reportUntil+'T00:00:00Z')-Date.parse(reportSince+'T00:00:00Z')>366*86400000;
 function updateReportSince(since:string){setCustomReportRange({since,until:since>reportUntil?since:reportUntil});setPeriod('custom');}
 function updateReportUntil(until:string){setCustomReportRange({since:until<reportSince?until:reportSince,until});setPeriod('custom');}
 const productById=useMemo(()=>new Map(snapshot.products.map(p=>[p.id,editingSale?{...p,stock:p.stock+(editingSale.lines||[]).filter(l=>l.productId===p.id).reduce((sum,l)=>sum+l.qty,0)}:p])),[snapshot.products,editingSale]);
 const contactById=useMemo(()=>new Map(snapshot.contacts.map(c=>[c.id,c])),[snapshot.contacts]);
 const contactBalances=useMemo(()=>{const result=new Map<string,{receivable:number;payable:number}>();for(const d of snapshot.debts){const balance=result.get(d.contactId)||{receivable:0,payable:0};balance[d.side]+=d.total-d.paid;result.set(d.contactId,balance);}return result;},[snapshot.debts]);
 const cartRows=useMemo(()=>frontCartEntries(cart,cartOrder).flatMap(([id,qty])=>{
  const catalog=productById.get(id);if(!catalog||qty<=0)return [];
  const basePrice=saleCatalogPrice(catalog,salePriceTier);
  let price=basePrice??0,priceError='';
  try{price=unitSalePrice(cartPrices[id]||'',basePrice);}catch(e){priceError=e instanceof Error?e.message:String(e);}
  const priceRaised=price!==catalog.price,raw=priceRaised?'':cartDiscounts[id]||'';
  let discount=0,discountError='';
  try{discount=discountAmount(price*qty,raw||'0');}catch(e){discountError=e instanceof Error?e.message:String(e);}
  return [{product:priceRaised?{...catalog,price}:catalog,qty,basePrice,catalogPrice:catalog.price,priceRaised,priceError,discountPercent:raw,discount,discountError,priceInput:cartPrices[id]??(basePrice===null?'':String(basePrice/100))}];
 }),[cart,cartOrder,productById,cartDiscounts,cartPrices,salePriceTier]);
 const returnRows=useMemo(()=>frontCartEntries(returnCart,returnOrder).flatMap(([id,qty])=>{
  const product=productById.get(id);
  return product?[{product,qty,discountPercent:'',discount:0,discountError:''}]:[];
 }),[returnCart,returnOrder,productById]);
 const receiptRows=frontCartEntries(receiptCart,receiptOrder).flatMap(([id,qty])=>{const product=productById.get(id);return product?[{product,qty,isNew:false}]:[];})
  .concat(receiptProducts.map(product=>({product,qty:product.stock,isNew:true})))
  .map(row=>{
   const {product}=row;
   let price=product.cost;
   try{if(receiptCostEdits[product.id]!==undefined)price=money(receiptCostEdits[product.id]);}catch{/* The editor shows invalid amounts. */}
   return {...row,product:{...product,price},discountPercent:'',discount:0};
  });
 const receiptTotal=receiptRows.reduce((sum,row)=>sum+row.product.price*row.qty,0);

 function removeReceiptItem(id:string){
  setReceiptProducts(current=>current.filter(product=>product.id!==id));
  setReceiptCart(current=>{const next={...current};delete next[id];return next;});
  setReceiptOrder(current=>current.filter(productId=>productId!==id));
  setReceiptCostEdits(current=>{const next={...current};delete next[id];return next;});
 }

 function importReceiptItems(items:ReturnType<typeof prepareReceiptImport>){
  const existing=items.filter(item=>!item.isNew);
  setReceiptCart(current=>({...current,...Object.fromEntries(existing.map(item=>[item.product.id,item.qty]))}));
  setReceiptOrder(current=>[...existing.map(item=>item.product.id),...current]);
  setReceiptProducts(current=>[...current,...items.filter(item=>item.isNew).map(item=>item.product)]);
  setReceiptCostEdits(current=>({...current,...Object.fromEntries(items.flatMap(item=>item.draftCost===undefined?[]:[[item.product.id,item.draftCost]]))}));
 }
 const cartSubtotal=cartRows.reduce((sum,row)=>sum+row.product.price*row.qty,0),cartTotal=cartSubtotal-cartRows.reduce((sum,row)=>sum+row.discount,0);
 let discountPercent=0;try{discountPercent=money(values.discountPercent||'0');}catch{}
 let paidNow=0;try{paidNow=money(values.paid||'0');}catch{}
 let legacyDiscount=0;try{legacyDiscount=discountAmount(cartTotal,String(discountPercent/100));}catch{}
 const checkoutDiscount=cartSubtotal-cartTotal+legacyDiscount,checkoutTotal=Math.max(0,cartSubtotal-checkoutDiscount);
 const inTrash=(p:Store['products'][number])=>Boolean(p.archived&&(!p.archivedAt||Date.now()-Date.parse(p.archivedAt)<30*86400000));
 const filtered=useMemo(()=>{
  const matchesCategory=catalogCategoryFilter(catalogGroups,productCategory,catalogCategories);
  const candidates=snapshot.products.filter(p=>
   (isReturn||(isCounter||access!=='admin'||!trashView?!p.archived:inTrash(p)))&&
   (!filterByStock||p.stock>0)&&matchesCategory(p));
  const ordered=orderProducts(candidates,productOrder);
  if(photoProductId)return ordered.filter(p=>p.id===photoProductId);
  if(page==='Товары'&&exactScan)return ordered.filter(p=>p.code===exactScan);
  if(!deferredSearch.trim())return ordered;
  return ordered.map(product=>({product,rank:productSearchRank(product,deferredSearch)}))
   .filter(({rank})=>Number.isFinite(rank)).sort((a,b)=>a.rank-b.rank).map(({product})=>product);
 },[snapshot.products,deferredSearch,isCounter,isReturn,access,trashView,today,productOrder,productCategory,catalogCategories,catalogGroups,page,exactScan,photoProductId,filterByStock]);
 const counterColumn=counterColumns(catalogWidth);
 const columns=(page==='Товары'||isCounter)?productColumns(catalogWidth,productLayout,desktop?productGridColumns:undefined):1;
 const peerLedger=useMemo<Store>(()=>({
  ...EMPTY_STORE,
  debts:(peerDebt?.ledgerDebts??peerDebt?.debts??[]).map((debt):Debt=>({
   ...debt,side:'receivable',contactId:'',customerName:peerBranchName,branchPeerId:peerBranchId,paused:true,
  })),
  movements:peerDebt?.movements??[],
 }),[peerBranchId,peerBranchName,peerDebt]);
 const debts=useMemo(()=>{
  const ledger=showPeerDebt?{...snapshot,debts:[
   ...snapshot.debts.filter(d=>debtAccountId(d)!==receivableBranchAccountId),...peerLedger.debts,
  ]}:snapshot;
  const accounts=debtAccounts(debtRange?{...ledger,debts:ledger.debts.filter(d=>d.due>=debtRange.since&&d.due<=debtRange.until)}:ledger);
  const query=deferredSearch.trim().toLowerCase();
  const matching=accounts.filter(a=>a.side===side&&a.remaining>0
   &&(a.name+' '+(snapshot.contacts.find(c=>c.id===a.contactId)?.phone||'')).toLowerCase().includes(query));
  return orderDebtAccounts(matching,debtOrder);
 },[snapshot,side,deferredSearch,debtRange,debtOrder,showPeerDebt,peerLedger.debts,receivableBranchAccountId]);
 const dueDebts=useMemo(()=>snapshot.debts.filter(d=>d.total>d.paid&&!d.paused&&d.due<=today),[snapshot.debts,today]);
 const lowStock=useMemo(()=>snapshot.products.filter(p=>!p.archived&&p.stock<=p.minimum),[snapshot.products]);
 const trashCount=useMemo(()=>snapshot.products.filter(inTrash).length,[snapshot.products,today]);
 const report=useMemo(()=>{if(page!=='Отчёты')return {t:storeReport(EMPTY_STORE),periodMovements:[],chart:[],salesDays:[]};const t=storeReport(snapshot,reportSince,reportUntil),periodMovements=snapshot.movements.filter(m=>!m.voided&&day(new Date(m.at))>=reportSince&&day(new Date(m.at))<=reportUntil);const expenseMap:Record<string,number>={};for(const m of periodMovements)if(m.expense>0)expenseMap[m.category]=(expenseMap[m.category]||0)+m.expense;const sorted=Object.entries(expenseMap).sort((a,b)=>b[1]-a[1]),chart=sorted.slice(0,5).map(([name,value])=>({name,value}));if(sorted.length>5)chart.push({name:'Прочее',value:sorted.slice(5).reduce((a,x)=>a+x[1],0)});return {t,periodMovements:periodMovements.slice().reverse(),chart,salesDays:reportMonthly?salesByMonthRange(periodMovements,reportSince,reportUntil):salesByDay(periodMovements,reportSince,reportUntil)};},[snapshot,reportSince,reportUntil,reportMonthly,page]);
 const {t,periodMovements,chart}=report;
 const activity=useMemo(()=>(snapshot.activity||[]).slice().reverse(),[snapshot.activity]);
 const sales=useMemo(()=>snapshot.movements.filter(m=>m.kind==='sale'&&!m.voided).slice().reverse(),[snapshot.movements]);
 const matchingDocuments=useMemo(()=>page==='Документы'
  ?filterDocuments(snapshot.movements,{tab:documentTab,query:deferredDocumentSearch,range:documentRange,admin:access==='admin'})
  :[],[page,snapshot.movements,deferredDocumentSearch,documentTab,documentRange,access]);
 function changeDocumentDate(edge:'since'|'until',date:string){
  setDocumentRange(current=>{
   if(!current)return {since:date,until:date};
   if(edge==='since')return {since:date,until:date>current.until?date:current.until};
   return {since:date<current.since?date:current.since,until:date};
  });
  setDocumentPage(1);
 }
 const documentPageSize=10,documentPages=Math.max(1,Math.ceil(matchingDocuments.length/documentPageSize)),shownDocumentPage=Math.min(documentPage,documentPages),pagedDocuments=matchingDocuments.slice((shownDocumentPage-1)*documentPageSize,shownDocumentPage*documentPageSize);
 const activeSale=sales.find(m=>m.id===selectedSale&&hasSaleDocument(m));
 const {activeReceipt,receiptError}=useMemo(()=>{if(page!=='Документы'||!activeSale)return {activeReceipt:null,receiptError:''};try{return {activeReceipt:receiptInCurrency(saleReceipt(snapshot,activeSale.id),displayedCurrency.currency),receiptError:''};}catch(e){return {activeReceipt:null,receiptError:e instanceof Error?e.message:String(e)};}},[snapshot,activeSale,page,displayedCurrency.currency]);
 const matchingContacts=useMemo(()=>{const query=deferredSearch.toLowerCase();return snapshot.contacts.filter(c=>!c.archived&&(c.name+c.phone).toLowerCase().includes(query));},[snapshot.contacts,deferredSearch]);
 const journalMovements=useMemo(()=>{const query=journalSearch.trim().toLocaleLowerCase();return snapshot.movements.slice().reverse().filter(m=>!query||[m.title,m.documentNumber,m.customerName,m.category,day(new Date(m.at)),m.kind].some(value=>value?.toLocaleLowerCase().includes(query)));},[snapshot.movements,journalSearch]);
 const latestMovements=useMemo(()=>snapshot.movements.filter(m=>!m.voided).slice(-5).reverse(),[snapshot.movements]);
 const changeProductArchive=useCallback((product:Product,archived:boolean)=>{
  if(access!=='admin'||lock.current||switchingBranch.current||archiveQueue.current.has(product.id))return;
  if(!archived&&product.archivedAt&&Date.now()-Date.parse(product.archivedAt)>=30*86400000){
   Alert.alert('Срок хранения истёк','Восстановить товар можно только в течение 30 дней после удаления.');
   return;
  }
  const branch=selectedBranchId();
  const confirm=async()=>{
   if(lock.current||switchingBranch.current||archiveQueue.current.has(product.id))return;
   if(branch!==selectedBranchId()){setToast('Филиал изменился. Повторите операцию.');return;}
   if(connection().offline||pendingCount){
    setToast('Подключитесь к интернету и проверьте неподтверждённые операции.');
    return;
   }
   if(reloading.current){setToast('Дождитесь обновления данных и повторите.');return;}

   const opId=randomUUID();
   archiveQueue.current.set(product.id,{archived,at:new Date().toISOString()});
   setArchiveChanges(new Map(archiveQueue.current));
   try{
    const next=await executeWithFeedback({type:'productArchive',productId:product.id,archived},opId);
    setStore(next);
    setAccess(role());
    setToast(archived?'Товар перемещён в корзину':'Товар восстановлен');
   }catch(e){
    setToast(errorText(e));
   }finally{
    archiveQueue.current.delete(product.id);
    setArchiveChanges(new Map(archiveQueue.current));
    if(!archiveQueue.current.size){
     try{setPending(await pendingOperations());}catch{}
    }
   }
  };
  Alert.alert(archived?'Переместить товар в корзину?':'Восстановить товар?',
   archived?'Товар можно будет восстановить в течение 30 дней. Документы и история продаж останутся.':'Товар вернётся в каталог без изменения документов и истории.',[
    {text:'Отмена',style:'cancel'},
    {text:archived?'В корзину':'Восстановить',style:archived?'destructive':'default',onPress:()=>void confirm()},
   ]);
 },[access,pendingCount,executeWithFeedback]);
 const editProduct=useCallback((product:Store['products'][number])=>open('productEdit',{productId:product.id,name:product.name,code:product.code,article:product.article||'',category:product.category,price:String(product.price/100),cost:String(product.cost/100),dealerPrice:String((product.dealerPrice??0)/100),qty:String(product.stock),minimum:String(product.minimum),unit:product.unit||'шт.',photoUri:product.photoUri||''}),[open]);
 const copyProduct=useCallback((product:Product)=>open('product',{
  name:product.name,category:product.category,price:String(product.price/100),cost:String(product.cost/100),
  dealerPrice:String((product.dealerPrice??0)/100),
  qty:'0',minimum:String(product.minimum),unit:product.unit||'шт.',photoUri:product.photoUri||'',
 }),[open]);
 const purchaseProduct=useCallback((product:Store['products'][number])=>open('purchase',{productId:product.id,cost:String(product.cost/100)}),[open]);
 const addProduct=useCallback((id:string,fromX=0,fromY=0)=>{const product=store?.products.find(p=>p.id===id);if(!product||(!isReturn&&product.archived))return;const quantity=(activeCart[id]||0)+1;if(isTransfer&&(quantity>product.stock||(!activeCart[id]&&Object.keys(activeCart).length>=100)))return;if((isReturn||isReceipt)&&quantity>1_000_000)return;if(isReceipt&&!activeCart[id]&&Object.keys(activeCart).length+receiptProducts.length>=100){setToast('В одной накладной не больше 100 товаров');return;}setActiveCart(current=>({...current,[id]:(current[id]||0)+1}));setActiveOrder(current=>[id,...current.filter(key=>key!==id)]);setCartPopup({product,quantity});const trigger:FlyTrigger={photoUri:product.photoUri,name:product.name};flyRef.current?.fly(trigger,fromX,fromY);},[store,activeCart,isReturn,isReceipt,isTransfer,receiptProducts.length,setActiveCart,setActiveOrder]);
 const screenItems=useMemo<ScreenItem[]>(()=>{
  if(page==='Товары'||isCounter){
   return filtered.map(item=>({kind:'product',item}));
  }
  if(page==='Долги')return debts.map(item=>({kind:'debt',item}));
  if(page==='Контакты')return matchingContacts.map(item=>({kind:'contact',item}));
  if(page==='История')return activity.map(item=>({kind:'activity',item}));
  if(page==='Журнал операций'&&access==='admin')return journalMovements.map(item=>({kind:'movement',item}));
  return [];
 },[page,isCounter,filtered,debts,matchingContacts,activity,journalMovements,access]);
 if(loading&&!store)return <MobipartLoading/>;
 if(loadError)return <SafeAreaView style={[styles.root,{padding:24}]}><Title>Не удалось открыть базу</Title><Text accessibilityRole="alert" style={styles.error}>{loadError}</Text><Label>Не удаляйте приложение: данные могут быть сохранены на устройстве.</Label>{pendingList}<Button title="Повторить" onPress={()=>void reload()}/><Button secondary title="Выйти из аккаунта" onPress={()=>void clearLocal().then(()=>supabase.auth.signOut({scope:'local'})).then(({error})=>{if(error)fail(error);}).catch(fail)}/></SafeAreaView>;
 if(!store&&access!=='admin')return <SafeAreaView style={[styles.root,{padding:24}]}><Title>Магазин ещё не создан</Title><Label>Администратор должен создать пустой магазин.</Label><Button title="Обновить" onPress={()=>void reload()}/></SafeAreaView>;
 if(!store)return <SafeAreaView style={styles.root}><ScrollView contentContainerStyle={{padding:26,gap:24,paddingTop:60}}><View style={{width:'100%',maxWidth:640,alignSelf:'center',gap:24}}>{Platform.OS!=='web'?<StoreBrand/>:<Text style={styles.brand}>MOBIPART</Text>}<Text style={styles.heroTitle}>Магазин.{ '\n'}Под контролем.</Text><Text style={{fontSize:18,color:C.muted,lineHeight:28}}>Товары, продажи и долги — в одном месте.</Text><Card><Title>Облачная база готова</Title><Label>Создайте пустой магазин и добавьте ваши товары. Данные сохранятся в Supabase для вашей организации.</Label></Card><Button title="Создать пустой магазин" onPress={()=>{if(lock.current)return;lock.current=true;initialize(false).then(setStore).catch(fail).finally(()=>{lock.current=false;});}}/></View></ScrollView></SafeAreaView>;

 const movementAmount=(m:Store['movements'][number])=>m.goodsTransferId?m.amount??0:m.kind==='sale'?m.revenue:m.kind==='return'?-m.revenue:m.kind==='expense'?m.expense:m.kind==='purchase'?(m.lines||[]).reduce((sum,l)=>sum+l.qty*l.price,0):m.kind==='opening'?store.debts.find(d=>d.id===m.debtId)?.total||0:Math.abs(m.cash);
 function showSaleDocument(id:string){const sale=store?.movements.find(m=>m.id===id);if(!sale||!hasSaleDocument(sale)){setToast(sale?.documentHidden?'Документ в корзине':'Продажа оформлена без документа A4');return;}setSelectedSale(id);setPage('Документы');}
 const metric=(label:string,value:number)=><View style={styles.metric}><Label>{label}</Label><Text style={styles.metricValue}>{format(value)}</Text></View>;
 const paymentMethodChoices=()=> <View style={{gap:8}}><Label>Способ оплаты</Label><View style={styles.actions}><Button secondary={v('paymentMethod')!=='cash'} title="Наличные" onPress={()=>change('paymentMethod','cash')}/><Button secondary={v('paymentMethod')!=='transfer'} title="Перевод" onPress={()=>change('paymentMethod','transfer')}/></View></View>;


 function editContact(c:Contact){if(access!=='admin')return;contactOriginal.current=c;open('contactEdit',{name:c.name,phone:c.phone,note:c.note});}
 function deleteContact(c:Contact){if(access!=='admin')return;Alert.alert('Удалить контакт?',`${c.name}. История продаж и оплат сохранится. Контакт с непогашенным долгом удалить нельзя.`,[{text:'Отмена',style:'cancel'},{text:'Удалить',style:'destructive',onPress:()=>{operation.current=randomUUID();void commit({type:'contactDelete',contactId:c.id,expectedContact:c},false);}}]);}
 const contactName=(id:string)=>id?contactById.get(id)?.name||'Контакт':'Покупатель не указан';
 const debtCard=(d:Debt)=>{
  const name=d.contactId?contactName(d.contactId):d.customerName||'Без имени';
  return <Card key={d.id}>
   <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
    <View style={{flex:1,minWidth:0}}><Row title={name} sub={`${d.due<today?'Просрочен':d.due===today?'Сегодня':'Срок'} · ${d.due}`} value={format(d.total-d.paid)} onPress={()=>setSelectedDebtAccount(debtAccountId(d))}/></View>
    <ActionMenu compact accessibilityLabel={'Действия напоминания · '+name} items={[
     {icon:'check',label:d.side==='receivable'?'Принять оплату':'Оплатить долг',disabled:busy,onPress:()=>payDebt(d)},
     {icon:'bell',label:d.paused?'Возобновить напоминания':'Пауза напоминаний',disabled:busy,onPress:()=>{operation.current=randomUUID();void commit({type:'pause',debtId:d.id},false);}},
    ]}/>
   </View>
   <Label>{d.source} • оплачено {format(d.paid)}</Label>
  </Card>;
 };
 const historyTime=(at:string)=>new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Bishkek',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(at));
 const historyValue=activityValue;

 function openReturn(sale:Store['movements'][number],all=false){operation.current=randomUUID();setError('');setSelectedSale('');setSelectedDebtAccount('');setReturningSale({sale,all});}
 async function saveStock(command:Command){if(lock.current)return false;operation.current=randomUUID();if(command.type==='supplierReceipt'){receiptOperation.current=operation.current;command={...command,documentCurrency:currentDocumentCurrency};}return commit(command,false);}
 const stockMovement=store.movements.find(item=>item.id===stockDocument&&!item.voided&&!item.documentHidden&&(item.kind==='return'||item.stockDocument));
 function payAccount(accountId:string){setSelectedDebtAccount('');open('accountPayment',{accountId});}
 function payDebt(d:Debt){payAccount(debtAccountId(d));}
 const paymentAccount=form==='accountPayment'?findDebtAccount(store,v('accountId')):undefined;
 const acceptsAdvance=!!paymentAccount&&!!customerForAdvance(store,paymentAccount.id);
 let advanceAmount=0;
 if(acceptsAdvance&&paymentAccount){
  try{advanceAmount=Math.max(0,money(v('amount'))-paymentAccount.remaining);}catch{/* Sum is validated when the form is submitted. */}
 }
 const photoSearchButton=<Pressable accessibilityRole="button" accessibilityLabel="Поиск по фото" onPress={()=>setPhotoSearchOpen(true)} style={styles.avatar}><Icon name="camera"/></Pressable>;
 const stockFilter=stockFilterAvailable&&<Button secondary={!inStockOnly} title="Только в наличии" icon={inStockOnly?'check':undefined}
  onPress={()=>{setInStockOnly(current=>!current);listRef.current?.scrollToOffset({offset:0,animated:false});}}/>;
 const categoryMenu=<CatalogCategoryMenu groups={catalogGroups} selected={productCategory} onSelect={id=>{setProductCategory(id);setSearch('');}} onOpen={()=>void refreshCatalog(true)} extraItems={access==='admin'?[{icon:'edit',label:'Изменить категории',onPress:()=>setCategoriesOpen(true)}]:[]}/>;
 const catalogSettings=<ActionMenu compact accessibilityLabel={isTransfer?'Действия передачи':'Настройки каталога'} items={[
  ...(isTransfer&&transferDestination?[
   {icon:'intake',label:incoming.length?'Входящие передачи · '+incoming.length:'Входящие передачи',onPress:()=>{setTransferPanel('incoming');void refreshTransfers();}},
   ...(access==='admin'?[{icon:'restore',label:'История передач',onPress:()=>setTransferHistoryOpen(true)},
    {icon:'refresh',label:'Повторить отправку',disabled:busy||connection().offline,onPress:()=>void retryTransfers()},
    {icon:'draft',label:'Долг филиала',onPress:()=>{setSide(currentBranch===oshBranchId?'payable':'receivable');navigate('Долги');}}]:[]),
   {icon:'bell',label:'Push-уведомления',onPress:()=>setTransferPanel('notifications')},
  ]:[]),
  ...(page==='Товары'&&access==='admin'&&!trashView?[{icon:'restore' as const,label:'Импорт товаров',onPress:()=>{setError('');setProductImportOpen(true);}}]:[]),
  ...(page==='Товары'&&!trashView?[{icon:'box' as const,label:'Экспорт каталога',onPress:()=>setCatalogExportOpen(true)}]:[]),
  {icon:'image',label:showPhotos?'Скрыть фото':'Показать фото',onPress:()=>setShowPhotos(value=>!value)},
  {icon:productLayout==='list'?'check':'box',label:'Список',onPress:()=>setProductLayout('list')},
  {icon:productLayout==='grid'?'check':'box',label:'Карточки в ряд',onPress:()=>setProductLayout('grid'),
   subItems:desktop?[
    ...([4,5,6,7,8] as const).map(count=>({icon:productGridColumns===count?'check':'box',label:count+' в ряду',onPress:()=>{setProductLayout('grid');setProductGridColumns(count);}})),
    {icon:'edit',label:'Указать количество',onPress:()=>{setGridInput(String(productGridColumns));setGridInputOpen(true);}},
   ]:undefined},
  {icon:productOrder==='alphabetical'?'check':'arrows',label:'По названию · A–Z',onPress:()=>setProductOrder('alphabetical')},
  {icon:productOrder==='newest'?'check':'arrows',label:'Сначала новые',onPress:()=>setProductOrder('newest')},
  {icon:productOrder==='oldest'?'check':'arrows',label:'Сначала старые',onPress:()=>setProductOrder('oldest')},
 ]}/>;
 const activityContact=activityContactId?store.contacts.find(contact=>contact.id===activityContactId&&!contact.archived):undefined;
 const stockPreview=stockMovement?receiptInCurrency(stockReceipt(store,stockMovement),displayedCurrency.currency):undefined;
 const stockMoney=documentMoney(stockPreview?.documentCurrency);
 const fullReceipt=stockMovement?.stockDocument==='supplierReceipt'||stockMovement?.stockDocument==='branchTransferAccept';
 const canEditReceiptProducts=access==='admin'&&fullReceipt;
 function closeStockDocument(){if(!lock.current){setCorrectingReceipt(undefined);setDocumentPrices(undefined);setStockDocument('');}}
 const priceDraft=documentPrices?.id===stockDocument?documentPrices:undefined;
 async function saveReceiptProductPrices(){
  if(!priceDraft||!canEditReceiptProducts||busy)return;
  try{
   const updates=Object.entries(priceDraft.values).flatMap(([id,values])=>{
    const product=productById.get(id);
    if(!product||product.archived)throw Error('Карточка товара недоступна.');
    const price=money(values.price),dealerPrice=money(values.dealerPrice);
    return price===product.price&&dealerPrice===(product.dealerPrice??0)?[]:[{product,price,dealerPrice}];
   });
   for(const {product,price,dealerPrice} of updates){
    if(!await saveStock({type:'productUpdate',expectedProduct:product,product:{...product,price,dealerPrice}}))return;
   }
   setDocumentPrices(undefined);
  }catch(error){fail(error);}
 }
 async function editReceiptPhoto(product:Product,camera:boolean){
  if(busy||!canEditReceiptProducts)return;
  try{
   const uri=await pickPhoto(camera);
   if(uri)await saveStock({type:'productPhoto',productId:product.id,photoUri:uri});
  }catch(error){fail(error);}
 }

 function sendTransferInBackground(){
  const branch=selectedBranchId();
  setToast('Передача сохранена. Отправляем в филиал…');
  void deliverPendingTransfers(true).then(()=>{
   if(selectedBranchId()!==branch)return;
   transferRetryBranch.current=undefined;
   setTransferError('');
   setToast('Передача отправлена в другой филиал');
  }).catch(error=>{
   if(selectedBranchId()!==branch)return;
   transferRetryBranch.current=branch;
   setTransferError(errorText(error));
   setToast('Товары списаны. Приложение повторит отправку.');
  });
 }
 async function retryTransfers(){
  try{await deliverPendingTransfers();setTransferError('');setToast('Ожидавшие передачи отправлены');}
  catch(error){setTransferError(errorText(error));}
 }

 async function cancelTransfer(id:string){
  const branch=selectedBranchId();
  if(!branch||lock.current||reloading.current||connection().offline||pendingCount>0)return 'Дождитесь синхронизации и повторите отмену.';
  lock.current=true;setBusy(true);
  try{
   await cancelOutgoingTransfer(branch,id);
   setToast('Передача отменена. Товары возвращены на склад.');
   setTransferError('');
   try{setStore(await load());}catch{return 'Передача отменена. Обновите данные, чтобы увидеть остатки.';}
  }catch(error){return errorText(error);}
  finally{lock.current=false;setBusy(false);}
 }

 async function changeDocumentVisibility(id:string,hidden:boolean){
  if(access!=='admin'||lock.current)return;
  operation.current=randomUUID();
  const saved=await commit({type:hidden?'documentHide':'documentRestore',movementId:id},false);
  if(saved){
   if(hidden){setSelectedSale(current=>current===id?'':current);setStockDocument(current=>current===id?'':current);}
   setToast(hidden?'Документ перемещён в корзину':'Документ восстановлен');
  }
 }
 function hideDocument(id:string,number:string){
  const message=`${number}. Долг, оплаты, остатки и отчёты сохранятся.`;
  const hide=()=>void changeDocumentVisibility(id,true);
  if(Platform.OS==='web'){if(window.confirm('Переместить документ в корзину?\n'+message))hide();}
  else Alert.alert('Переместить документ в корзину?',message,[{text:'Отмена',style:'cancel'},{text:'Удалить документ',style:'destructive',onPress:hide}]);
 }
 function editSale(saleId:string,number:string){const sale=store?.movements.find(m=>m.id===saleId&&m.kind==='sale'&&!m.voided);if(!sale?.lines?.length)return;if(sale.documentHidden){setToast('Сначала восстановите документ.');return;}const d=store?.debts.find(d=>d.id===sale.debtId);if(d?.paid){fail(Error('Сначала отмените погашения этой продажи в истории контакта.'));return;}setEditingSale(sale);setSalePriceTier('wholesale');setSaleContactId(d?.contactId||sale.contactId||'');const newCart:Record<string,number>={};for(const l of sale.lines)newCart[l.productId]=(newCart[l.productId]||0)+l.qty;setCart(newCart);setCartDiscounts(Object.fromEntries((sale.lines||[]).filter(l=>l.discountPercent!==undefined).map(l=>[l.productId,String((l.discountPercent||0)/100)])));setCartPrices(Object.fromEntries(sale.lines.filter(l=>l.price!==(productById.get(l.productId)?.price??l.price)&&!l.discount).map(l=>[l.productId,String(l.price/100)])));setCartOrder(Object.keys(newCart).reverse());setSelectedDebtAccount('');navigate('Продажи');setToast('Редактирование '+number);}
 function editDebt(d:Debt){debtOriginal.current=d;setSelectedDebtAccount('');open('debtEdit',{contactId:d.contactId,customerName:d.customerName||store?.contacts.find(c=>c.id===d.contactId)?.name||'',amount:String(d.total/100),due:d.due,dueTime:d.dueTime||'09:00'});}
 function editPayment(m:Store['movements'][number]){paymentOriginal.current=m;setSelectedDebtAccount('');open('paymentEdit',{debtId:m.debtId||'',amount:String(Math.abs(m.cash)/100),paymentMethod:m.paymentMethod||'cash'});}
 function deleteDebtOperation(m:Store['movements'][number],d?:Debt){if(access!=='admin')return;if(m.kind==='sale'){if(hasSaleDocument(m))hideDocument(m.id,m.documentNumber||m.title);return;}Alert.alert('Аннулировать операцию?',m.paymentGroupId?'Весь платёж будет отменён по всем связанным долгам.':m.kind==='payment'?'Платёж будет отменён, долг и денежное движение пересчитаны.':'Начальный долг будет отменён. При наличии погашений сначала отмените платежи.',[{text:'Отмена',style:'cancel'},{text:'Аннулировать',style:'destructive',onPress:()=>{operation.current=randomUUID();if(m.paymentGroupId)void commit({type:'accountPaymentVoid',groupId:m.paymentGroupId},false);else if(m.kind==='payment')void commit({type:'paymentVoid',paymentId:m.id,expectedMovement:m},false);else if(d)void commit({type:'debtVoid',debtId:d.id,expectedDebt:d},false);}}]);}
 async function sendReceipt(mode:'print'|'share',format:'a4'|'thermal58'|'thermal80'='a4'){if(!activeReceipt||docLock.current)return;docLock.current=true;setDocBusy(true);try{await outputReceipt(activeReceipt,mode,access==='admin',format);}catch(e){fail(e);}finally{docLock.current=false;setDocBusy(false);}}
 function renderScreenItem({item:row}:{item:ScreenItem}){
  if(row.kind==='product')return <View style={columns>1?{flex:1,maxWidth:(catalogWidth-36-(columns-1)*12)/columns}:undefined}><ProductCard catalogWidth={catalogWidth} showPhotos={showPhotos} layout={productLayout} product={page==='Продажи'?productById.get(row.item.id)||row.item:row.item} selling={isCounter} returning={isReturn||isReceipt} admin={access==='admin'} showStock={showStock} quantity={activeCart[row.item.id]||0} onAdd={addProduct} onEdit={editProduct} onPreviewPhoto={page==='Товары'||page==='Продажи'?previewProductPhoto:undefined} localPhotoAccountId={photoProductId?accountId:undefined} onCopy={copyProduct} onPrintLabel={p=>setLabelProductId(p.id)} onHistory={p=>setHistoryProductId(p.id)} onPurchase={purchaseProduct} onArchive={changeProductArchive}/></View>;
  if(row.kind==='debt'){
   const a=row.item;
   const isPeer=manageBranchDebt&&a.id===receivableBranchAccountId;
   const isPayableBranch=a.id===payableBranchAccountId;
   const overdue=a.debts.some(d=>!d.branchPeerId&&d.total>d.paid&&d.due<today);
   const status=overdue?'Просрочен':'Ожидает оплаты',statusColor=overdue?C.red:C.muted;
   return <View style={{flexDirection:'row',alignItems:'center',gap:8,paddingLeft:12,borderBottomWidth:1,borderBottomColor:C.line}}>
    <Pressable accessibilityRole="button" accessibilityHint="Открывает ведомость расчётов" onPress={()=>setSelectedDebtAccount(a.id)} style={{flex:1,minWidth:0,minHeight:44,justifyContent:'center'}}><Text style={styles.bold}>{a.name}</Text><Text style={{fontSize:12,color:statusColor}}>{status}</Text></Pressable>
    <Text style={[styles.bold,{color:statusColor,maxWidth:'32%',textAlign:'right'}]}>{format(a.remaining)}</Text>
    <Button secondary
     title={isPeer?'Открыть':isPayableBranch?'Заявка на оплату':a.side==='receivable'?'Принять оплату':'Оплатить долг'}
     disabled={!isPeer&&(busy||pendingCount>0||connection().offline||isPayableBranch&&!manageBranchDebt)}
     onPress={()=>isPeer?setSelectedDebtAccount(a.id):payAccount(a.id)}/>
   </View>;
  }
  if(row.kind==='contact'){const c=row.item;return <ContactCard contact={c} admin={access==='admin'} busy={busy} onEdit={()=>editContact(c)} onDelete={()=>deleteContact(c)} onConsent={()=>Alert.alert('Согласие на напоминания',c.whatsappConsent?'Остановить автоматические сообщения этому контакту?':'Подтвердите, что клиент согласился получать напоминания о долге в WhatsApp на этот номер.',[{text:'Отмена'},{text:'Подтвердить',onPress:()=>{operation.current=randomUUID();void commit({type:'contactConsent',contactId:c.id,consent:!c.whatsappConsent},false);}}])} onActivity={()=>setActivityContactId(c.id)}/>;}
 if(row.kind==='activity'){const a=row.item;return <Card key={a.id}><Row title={a.entityName||a.entityId} sub={`${a.action} · ${historyTime(a.at)}`} value={a.entityType==='product'?'Товар':a.entityType==='document'?'Документ':'Долг'}/><Label>Кто: {activityActor(a.actorLabel)}</Label>{Object.entries(a.changes||{}).map(([key,value])=><Label key={key}>{key}: {value.before===undefined?'—':historyValue(key,value.before)} → {value.after===undefined?'—':historyValue(key,value.after)}</Label>)}</Card>;}
  const m=row.item,linked=m.debtId?store?.debts.find(d=>d.id===m.debtId):undefined;return <Card><Row key={m.id} title={movementDisplayTitle(m)} sub={`${historyTime(m.at)}${linked?' · '+(linked.branchPeerId?linked.customerName:contactName(linked.contactId)):''}${m.voided?' · Аннулировано':''}`} value={format(movementAmount(m))} onPress={page==='Журнал операций'&&!m.documentHidden&&!m.voided?(hasSaleDocument(m)?()=>showSaleDocument(m.id):m.stockDocument||m.kind==='return'?()=>setStockDocument(m.id):undefined):undefined}/>{m.kind==='sale'&&<Label>Выручка: {format(m.revenue)} · получено при продаже: {format(m.cash)}{linked?' · начислено в долг: '+format(linked.total):''}</Label>}{m.kind==='return'&&<Label>Возвращено денег: {format(-m.cash)} · долг уменьшен: {format(m.debtReduction||0)}</Label>}{m.kind==='opening'&&!m.goodsTransferId&&<Label>Начальный остаток долга. Выручка и денежное движение: {format(0)}.</Label>}{m.kind==='payment'&&!m.goodsPayment&&<Label>{m.cash>=0?'Получено':'Выплачено'}: {format(Math.abs(m.cash))}. {m.customerAdvance?'Аванс клиента':'Погашение долга'}.</Label>}</Card>;
 }
 const draftsButton=<DraftsButton store={store} busy={busy} desktop={desktop} onOpen={resumeDraft} onDelete={d=>Alert.alert('Удалить черновик?','Черновик будет удалён без изменения учёта.',[{text:'Отмена',style:'cancel'},{text:'Удалить',style:'destructive',onPress:()=>{operation.current=randomUUID();void commit({type:'draftDelete',draftId:d.id},false);}}])}/>;
 function nextProductBarcode(){
  const codes=[...(store?.products??[]).map(p=>p.code),...receiptProducts.map(p=>p.code),...receiptFields.map(row=>row.values.code??'')];
  return generateProductCode(codes,()=>Number.parseInt(randomUUID().replace(/-/g,'').slice(0,12),16));
 }
 async function saveProductBarcode(){
  if(!labelProduct||labelProduct.code.trim()||access!=='admin')return;
  if(busy||lock.current||reloading.current||pendingCount||connection().offline)throw Error('Подключитесь к интернету и дождитесь синхронизации.');
  const code=nextProductBarcode();
  operation.current=randomUUID();
  if(!await commit({type:'productUpdate',expectedProduct:labelProduct,product:{...labelProduct,code}},false))throw Error('Не удалось сохранить штрихкод. Обновите данные и повторите.');
 }
 function productFields(v:(key:string)=>string,change:(key:string,value:string)=>void,receiptId?:string){
  const input=(key:string,label:string,numeric=false)=><Field key={key} label={label} value={v(key)} onChange={value=>change(key,value)} numeric={numeric}/>;
  const rate=store?.dollarRate??0,canUseUSD=validDollarRate(rate),usd=v('priceCurrency')==='USD';
  let labelPrice='';
  try{labelPrice=currencyDisplay(usd?'USD':'KGS',rate).format(productPrice(v,'price'));}catch{}
  const keys:('price'|'cost'|'dealerPrice')[]=access==='admin'?['price','cost','dealerPrice']:['price','dealerPrice'];
  function switchProductCurrency(next:Currency){
   setError('');
   try{
    if(next==='KGS'){
     const updated=keys.filter(key=>v(key+'USDSet')).map(key=>[key,v(key+'USD').trim()?String(productPrice(v,key)/100):''] as const);
     for(const [key,value] of updated){change(key,value);change(key+'USDSet','');}
    }
    change('priceCurrency',next);
   }catch(e){setError(errorText(e));}
  }
  function priceInput(key:'price'|'cost'|'dealerPrice',label:string){
   if(!usd)return input(key,label+', сом *',true);
   let value=v(key+'USD');
   if(!v(key+'USDSet')&&v(key).trim()&&canUseUSD){
    try{value=String(toDollars(money(v(key)),rate)/100);}catch{value='';}
   }
   let equivalent:string|undefined;
   try{equivalent=(productPrice(v,key)/100).toLocaleString('ru-RU',{maximumFractionDigits:2})+' сом';}catch{}
   return <View style={{gap:4}}><Field label={label+', USD *'} value={value} numeric onChange={raw=>{change(key+'USD',raw);change(key+'USDSet','1');}}/>{equivalent&&<Label>{equivalent}</Label>}</View>;
  }
  const limited=form==='productEdit'&&access==='user';
  const photoCard=<Card><Title>Фото товара</Title><PhotoEditor uri={v('photoUri')} busy={busy} onPick={camera=>void choosePhoto(camera,receiptId)} onRemove={limited?undefined:()=>change('photoUri','')}/></Card>;
  const barcodeCard=<Card><View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}}><Title>QR / штрихкод</Title><Label>Необязательно</Label></View><Field label="Штрихкод / QR-код" value={v('code')} onChange={x=>change('code',x)}/><ProductBarcodeField product={{name:v('name'),code:v('code'),priceText:labelPrice}} allowPrint={!limited} busy={busy} onGenerate={()=>change('code',nextProductBarcode())}/><Button secondary icon="scan" title="Сканировать код" disabled={busy} onPress={()=>startScan('product',receiptId)}/>{!receiptId&&duplicateProducts.length>0&&<><Label>С этим кодом уже есть {duplicateProducts.length} товар(а). {limited?'Для этой карточки укажите другой код.':'Выберите существующий ниже или сохраните отдельный товар с собственным названием и ценами.'}</Label>{duplicateProducts.map(p=><Row key={p.id} title={p.name} sub={`Продажа ${format(p.price)}${showStock?` · остаток ${p.stock}`:''}`} value={access==='admin'?`Закупка ${format(p.cost)}`:undefined} onPress={()=>{setForm(null);setPage('Товары');setSearch(p.code);}}/>)}</>}{!limited&&<Label>Нет кода? Оставьте поле пустым. Название и цену заполните вручную.</Label>}</Card>;
  if(limited)return <View style={{alignSelf:'center',width:'100%',maxWidth:680,gap:12}}><Title>{v('name')}</Title>{photoCard}{barcodeCard}</View>;
  return <View style={{flexDirection:desktop?'row':'column',gap:16,alignItems:'stretch'}}><View style={{flex:desktop?3:undefined,minWidth:0,gap:12}}>
 <Card><Title>Основное</Title>{input('name','Название товара *')}{input('article','Артикул (необязательно)')}<Label>Валюта цен</Label><View style={styles.actions}><Button title="Сом" secondary={usd} disabled={busy} onPress={()=>switchProductCurrency('KGS')}/><Button title="Доллар" secondary={!usd} disabled={busy||!canUseUSD} onPress={()=>switchProductCurrency('USD')}/></View>{usd&&canUseUSD?<Label>{'1 USD = '+(rate/100).toLocaleString('ru-RU')+' сом. Цены сохраняются в сомах.'}</Label>:!canUseUSD&&<Label>Для ввода в долларах задайте курс филиала в настройках.</Label>}<View style={styles.formColumns}><View style={styles.formColumn}>{input('qty',receiptId?'Количество в накладной *':form==='product'?'Количество при добавлении *':'Количество на складе *',true)}</View>{access==='admin'&&<View style={styles.formColumn}>{input('minimum','Минимальный остаток *',true)}</View>}<View style={styles.formColumn}>{priceInput('price','Оптовая цена')}</View><View style={styles.formColumn}>{priceInput('dealerPrice','Дилерская цена')}</View>{access==='admin'&&<View style={styles.formColumn}>{priceInput('cost','Закупочная цена')}</View>}<View style={styles.formColumn}>{input('unit','Ед. измерения')}</View><View style={[styles.formColumn,{zIndex:30}]}><ProductCategoryField categories={catalogCategories} value={v('category')} onChange={value=>change('category',value)} /></View></View>{access==='user'&&<Label>Закупочная цена скрыта для роли «Пользователь».</Label>}</Card></View><View style={{flex:desktop?2:undefined,minWidth:0,gap:12}}>
 {photoCard}{barcodeCard}
 <Label>{receiptId?'Товар появится на складе после проведения накладной.':form==='product'?'Указанное количество сразу попадёт в остаток товара.':'Все изменения сохранятся в Supabase.'}</Label></View></View>;
 }
 function beginReturn(){
  if(connection().offline||pendingCount){setToast('Подключитесь к интернету и проверьте неподтверждённые операции');return;}
  operation.current=randomUUID();returnCartOperation.current=operation.current;setError('');setReturnCheckout(true);
 }
 const isOshTransfer=currentBranch===oshBranchId;
 const activeTransferTier:TransferPriceTier=isOshTransfer?'cost':transferTier;
 const transferRows=frontCartEntries(transferCart,transferOrder).flatMap(([id,qty])=>{
  const product=productById.get(id);
  if(!product)return [];
  const basePrice=transferTier==='dealer'?product.dealerPrice??0:product.price;
  const price=transferPrices[id]?.[transferTier]??String(basePrice/100);
  let transferUnitPrice=product.cost,priceError='';
  if(!isOshTransfer){
   try{transferUnitPrice=money(price);}
   catch(e){transferUnitPrice=0;priceError=e instanceof Error?e.message:String(e);}
  }
  return [{product,qty,discount:0,discountPercent:'',priceError,transferUnitPrice,transferPriceTier:activeTransferTier,
   transferPricing:isOshTransfer?{tier:'cost' as const}:{tier:transferTier,price,
    edit:(value:string)=>setTransferPrices(current=>({...current,[id]:{...current[id],[transferTier]:value}})),
   }}];
 });
 const transferTotal=transferRows.reduce((total,row)=>total+row.qty*row.transferUnitPrice,0);
 const oshDebtBalance=currentBranch===oshBranchId?branchDebtBalance(store.debts,karaBranchId):0;
 const branchPaymentUnavailable=busy||pendingCount>0||connection().offline;
 const isPeerStatement=manageBranchDebt&&selectedDebtAccount===receivableBranchAccountId;
 const isLocalBranchStatement=!!peerBranchId&&selectedDebtAccount===payableBranchAccountId;
 const branchStatement=(isPeerStatement||isLocalBranchStatement)?{
  name:peerBranchName,
  side:isPeerStatement?'receivable' as const:'payable' as const,
  onOpening:isPeerStatement?()=>{setSelectedDebtAccount('');open('branchDebtOpening');}:undefined,
 }:undefined;
 const isBranchPaymentForm=form==='accountPayment'&&manageBranchDebt&&v('accountId')===payableBranchAccountId;
 const transferTotalTooLarge=transferTotal>100_000_000_000;
 const transferPriceSelector=isTransfer&&!isOshTransfer?<View style={{gap:6}}>
  <Label>Цена для всей передачи</Label>
  <View style={[styles.actions,{flexWrap:'wrap'}]}>{(['wholesale','dealer'] as const).map(tier=><Pressable key={tier} accessibilityRole="button"
   accessibilityLabel={transferPriceLabel(tier)+' цена для всей передачи'} accessibilityState={{selected:tier===activeTransferTier}}
   style={[styles.chip,tier===activeTransferTier&&styles.chipActive]} onPress={()=>setTransferTier(tier)}>
   <Text style={{color:tier===activeTransferTier?C.onAccent:C.ink,fontWeight:'600'}}>{transferPriceLabel(tier)}</Text>
  </Pressable>)}</View>
 </View>:undefined;
 const salePriceSelector=<View style={{gap:6}}>
  <Label>Цена продажи</Label>
  <View style={[styles.actions,{flexWrap:'wrap'}]}>
   {(['wholesale','dealer'] as const).map(tier=><Pressable key={tier} accessibilityRole="button"
    accessibilityLabel={transferPriceLabel(tier)+' цена для продажи'} accessibilityState={{selected:salePriceTier===tier,disabled:busy||pendingCount>0}}
    disabled={busy||pendingCount>0} style={[styles.chip,salePriceTier===tier&&styles.chipActive]} onPress={()=>changeSalePriceTier(tier)}>
    <Text style={{color:salePriceTier===tier?C.onAccent:C.ink,fontWeight:'600'}}>{transferPriceLabel(tier)}</Text>
   </Pressable>)}
  </View>
 </View>;
 const stackedHeader=!desktop&&width<(isCounter?600:420);
 const slowWriteStatus=slowWrites>0&&<View accessibilityLiveRegion="polite" style={{flexDirection:'row',alignItems:'center',gap:8,borderTopWidth:1,borderTopColor:C.line,paddingHorizontal:16,paddingVertical:10,backgroundColor:C.bg}}>
  <ActivityIndicator size="small" color={C.green} accessibilityElementsHidden/>
  <Label>Сервер отвечает дольше обычного. Ожидаем подтверждения операции.</Label>
 </View>;
 const cartWidgetProps={flyRef,showStock,priceSelector:page==='Продажи'?salePriceSelector:transferPriceSelector,transferring:isTransfer,returning:isReturn,receiving:isReceipt,cartItems:isTransfer?transferRows:isReturn?returnRows:isReceipt?receiptRows:cartRows,cartTotal:isTransfer?transferTotal:isReceipt?receiptTotal:cartTotal,onCheckout:()=>isTransfer?setTransferCheckout(true):isReturn?beginReturn():isReceipt?setReceiptCheckout(true):open('checkout',editingSale?{}:{paid:String(cartTotal/100),discountPercent:'0',paymentMethod:'cash'}),onRemove:(id:string)=>{if(isTransfer)setTransferPrices(current=>{const next={...current};delete next[id];return next;});if(isReceipt){removeReceiptItem(id);return;}if(!isReturn&&!isReceipt&&!isTransfer)setCartDiscounts(c=>{const n={...c};delete n[id];return n;});if(!isReturn&&!isReceipt&&!isTransfer)setCartPrices(current=>{const next={...current};delete next[id];return next;});setActiveCart(c=>{const n={...c};delete n[id];return n;});},onChangePrice:changeSalePrice,onChangeQty:(id:string,qty:number)=>{if(isReceipt&&receiptProducts.some(p=>p.id===id))setReceiptProducts(current=>current.map(p=>p.id===id?{...p,stock:qty}:p));else setActiveCart(c=>({...c,[id]:qty}));}};
 return <CurrencyDisplayContext.Provider value={displayedCurrency}><SafeAreaView style={styles.root} edges={['top','bottom']}><WorkspaceShell branches={branches} currentBranch={selectedBranchId()} onSwitchBranch={id=>void switchBranch(id)} page={page} onNavigate={p=>navigate(p as Page)} admin={access==='admin'} storeName={store.name} address={store.receiptDetails?.address} login={login} offline={connection().offline}><View nativeID="mobipart-swipe-screen" style={{flex:1,flexDirection:'row',minHeight:0}}><View style={{flex:1,minWidth:0}}><View nativeID="crm-main-header" style={[styles.header,desktop&&isCounter&&{paddingHorizontal:26,paddingTop:20,paddingBottom:16},stackedHeader&&{flexDirection:'column',alignItems:'stretch',gap:8,paddingHorizontal:16,paddingTop:12}]}><View style={{flex:stackedHeader?undefined:1,minWidth:0}}>{Platform.OS!=='web'?(isCounter?<Text style={styles.brand} numberOfLines={1}>{store.name}</Text>:<StoreBrand name={store.name}/>):!desktop&&<Text style={styles.brand} numberOfLines={1}>MOBIPART</Text>}<Text accessibilityRole="header" style={[styles.h1,stackedHeader&&{fontSize:23,lineHeight:28,marginTop:3},desktop&&isCounter&&{fontSize:42,marginTop:0,letterSpacing:-1}]}>{page==='Бот'?'Напоминания':page==='Копии'?'Резервные копии':page==='История'?'История изменений':page==='Ещё'?'Настройки':page}</Text>{page==='Главная'&&currentBranchName&&<Text style={{color:C.green,fontSize:15,fontWeight:'700',marginTop:4}}>Филиал · {currentBranchName}</Text>}{desktop&&isCounter&&<Text style={{fontSize:18,color:C.muted,marginTop:2}}>Выберите товары и добавьте их в корзину</Text>}</View><View style={[styles.headerActions,stackedHeader&&{alignSelf:'stretch',flexWrap:'wrap',justifyContent:isCounter?'space-between':'flex-end',gap:width<360?4:8}]}>{store.dollarRate!==undefined&&<Pressable accessibilityRole="button" accessibilityLabel={displayedCurrency.currency==='USD'?'Показать суммы в сомах':'Показать суммы в долларах'} onPress={switchCurrency} style={styles.avatar}><Text style={{color:C.ink,fontWeight:'700'}}>{displayedCurrency.currency==='USD'?'$':'сом'}</Text></Pressable>}<Pressable accessibilityRole="button" accessibilityLabel="Открыть напоминания" onPress={()=>navigate('Бот')} style={styles.avatar}><Icon name="bell" color={C.ink}/>{dueDebts.length>0&&<View style={styles.dot}/>}</Pressable><Pressable accessibilityRole="button" accessibilityLabel={connection().offline?'Нет связи · обновить данные':'Обновить данные'} accessibilityHint="Загрузить актуальные данные магазина" disabled={busy||loading} onPress={()=>void reload()} style={({pressed})=>[styles.avatar,{opacity:busy||loading?.45:pressed?.65:1}]}>{loading?<ActivityIndicator size="small" color={C.green}/>:<Icon name="refresh" color={C.ink}/>}</Pressable>{(page==='Продажи'||page==='Документы'||page==='Долги')&&draftsButton}{(isTransfer||isCounter&&!wideCart)&&catalogSettings}{isCounter&&!wideCart&&<CartButton {...cartWidgetProps}/>}</View></View>{(!desktop||connection().offline||pendingCount>0||archiveChanges.size>0||loading)&&<View style={styles.banner}><Text style={{color:C.green,fontSize:12}}>{demoMode?'Демо · данные этой вкладки':connection().offline?'Нет подключения':pendingCount?'Есть неподтверждённые операции':archiveChanges.size?'Синхронизация корзины товаров…':loading?'Обновление данных…':'Данные синхронизированы'} · {access==='admin'?'Администратор':'Продавец'}{desktop&&(isCounter||page==='Товары')?' · Ctrl+K поиск · F2 продажа':''}</Text></View>}
 <View style={{flex:1,flexDirection:'row',minHeight:0}}><View style={{flex:1,minWidth:0}} onLayout={e=>setCatalogWidth(e.nativeEvent.layout.width)}>
 {!form&&slowWriteStatus}
 {isCounter&&<Animated.View style={{height:searchAnim.interpolate({inputRange:[0,1],outputRange:[0,SEARCH_H]}),opacity:searchAnim,overflow:'hidden',paddingHorizontal:desktop?26:18}}><View style={[styles.actions,{paddingTop:10}]}><View style={{flex:1}}><TextInput placeholderTextColor={C.muted} ref={productSearchRef} accessibilityLabel="Поиск товаров" placeholder="Артикул, название, QR или штрихкод" value={search} onChangeText={value=>{setSearch(value);listRef.current?.scrollToOffset({offset:0,animated:false});}} style={styles.input}/></View><Pressable accessibilityRole="button" accessibilityLabel="Сканировать QR или штрихкод" onPress={()=>startScan()} style={styles.avatar}><Icon name="scan"/></Pressable>{photoSearchButton}{desktop&&categoryMenu}</View></Animated.View>}
 <FlatList<ScreenItem> nativeID="crm-main-scroll" style={{flex:1,minHeight:0}} ref={listRef} key={page+'-'+columns} numColumns={columns} columnWrapperStyle={columns>1?{gap:12,alignItems:'flex-start'}:undefined} extraData={{productLayout,productOrder,showPhotos,C,displayedCurrency}} data={screenItems} keyExtractor={screenItemKey} renderItem={renderScreenItem} initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content,desktop&&isCounter&&{paddingHorizontal:26,paddingTop:11},desktop&&isCounter&&productLayout==='list'&&{gap:0}]} scrollEventThrottle={16} onScroll={(page==='Товары'||isCounter)?handleProductScroll:undefined} ListHeaderComponent={<View style={{gap:14}}>{page==='Продажи'&&editingSale&&<Card><Title>Изменение {editingSale.documentNumber||editingSale.title}</Title><Label>Изменения применятся после сохранения.</Label><Button secondary title="Отменить редактирование" onPress={()=>{setEditingSale(null);resetCart();}}/></Card>}
 {connection().offline&&<Card><Title>Просмотр без интернета</Title><Label>Последняя синхронизация: {new Date(connection().lastSync).toLocaleString('ru-RU')}. Продажи и оплаты доступны после подключения к серверу.</Label></Card>}{pendingList}
 {page==='Главная'&&<>{demoMode&&<Card><Row title="Демонстрационный магазин" sub="Тестовые товары, продажи и документы"/><Button secondary title="Сбросить демо" onPress={()=>{resetDemo();void reload();}}/></Card>}<HomeActions onSale={()=>navigate('Продажи')} onExpense={()=>open('expense')} onScan={()=>startScan()}/>{access==='admin'&&<HomeOverview movements={store.movements} today={today} onOpen={()=>{setPeriod('week');navigate('Отчёты');}}/>}<Title>Требует внимания</Title><Card><Row title="Сроки оплаты" sub="Сегодня и просроченные" value={String(dueDebts.length)} onPress={()=>navigate('Бот')}/>{showStock&&<Row title="Мало товара" sub="Откроется список с быстрым пополнением" value={String(lowStock.length)} onPress={()=>setLowStockOpen(true)}/>}</Card><Title>Последние операции</Title><Card>{!store.movements.length&&<Label>Операции появятся после первой продажи.</Label>}{latestMovements.map(m=><Row key={m.id} title={movementDisplayTitle(m)} sub={`${day(new Date(m.at))} · ${hasSaleDocument(m)?'Предпросмотр документа':'Операция'}`} value={format(movementAmount(m))} onPress={hasSaleDocument(m)?()=>showSaleDocument(m.id):undefined}/>)}</Card></>}
 {(page==='Товары'||isCounter)&&<>
 {page==='Товары'&&<Animated.View style={{height:searchAnim.interpolate({inputRange:[0,1],outputRange:[0,SEARCH_H]}),opacity:searchAnim.interpolate({inputRange:[0,1],outputRange:[0,1]}),overflow:'hidden'}}><View style={[styles.actions,{paddingTop:2}]}><View style={{flex:1}}><TextInput placeholderTextColor={C.muted} ref={productSearchRef} accessibilityLabel="Поиск товаров" placeholder="Артикул, название, QR или штрихкод" value={search} onChangeText={setSearch} style={styles.input}/></View><Pressable accessibilityRole="button" accessibilityLabel="Сканировать QR или штрихкод" onPress={()=>startScan()} style={styles.avatar}><Icon name="scan"/></Pressable>{!trashView&&photoSearchButton}{catalogSettings}</View></Animated.View>}
 <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,flexWrap:'wrap'}}>{showStock&&!(desktop&&isCounter)&&<Label>{screenItems.length} товаров</Label>}<View style={styles.actions}>{page==='Товары'&&access==='admin'&&<Button secondary title={trashView?'← Каталог':`Корзина · ${trashCount}`} onPress={()=>{setTrashView(!trashView);setSearch('');}}/>}{page==='Товары'&&!trashView&&<Button icon="plus" title="Добавить товар" onPress={()=>open('product')}/>}{isReceipt&&access==='admin'&&<Button secondary title="Импорт накладной" onPress={()=>setReceiptCheckout(true)}/>} {isReceipt&&<Button icon="plus" title="Новый товар" disabled={receiptRows.length>=100} onPress={()=>{receiptFieldLimit.current=Math.max(1,100-receiptRows.length);setReceiptFields([newReceiptFields()]);open('receiptProduct');}}/>}</View></View>
 {page==='Товары'&&<View style={styles.actions}>{categoryMenu}{stockFilter}</View>}
 {!desktop&&isCounter&&<View style={styles.actions}>{categoryMenu}{stockFilter}</View>}
 {desktop&&page==='Продажи'&&<View style={styles.actions}>{stockFilter}</View>}
 {desktop&&isCounter&&productLayout==='list'&&filtered.length>0&&<View style={{flexDirection:'row',alignItems:'center',gap:counterColumn.gap,backgroundColor:C.bg,borderWidth:1,borderColor:C.line,borderTopLeftRadius:8,borderTopRightRadius:8,paddingHorizontal:12,paddingVertical:11}}>{showPhotos&&<View style={{width:counterColumn.photo}}><Text style={{fontSize:14,color:C.muted}}>Фото</Text></View>}<View style={{flex:1,minWidth:0}}><Text style={{fontSize:14,color:C.muted}}>Название товара</Text></View><View style={{width:counterColumn.article}}><Text style={{fontSize:14,color:C.muted}}>Артикул</Text></View><View style={{width:counterColumn.code}}><Text style={{fontSize:14,color:C.muted}}>Штрихкод / QR-код</Text></View><View style={{width:counterColumn.price}}><Text style={{fontSize:14,color:C.muted}}>Цена (сом)</Text></View>{showStock&&<View style={{width:counterColumn.stock}}><Text style={{fontSize:14,color:C.muted}}>В наличии</Text></View>}<View style={{width:counterColumn.action}}/></View>}
 {!screenItems.length&&<Card><Title>{productCategory||search||filterByStock?'Товары не найдены':trashView?'Корзина пуста':'Здесь пока пусто'}</Title><Label>{filterByStock?'Выключите фильтр «Только в наличии», чтобы увидеть товары с нулевым остатком.':productCategory||search?'Выберите другую категорию или нажмите «Все товары».':trashView?'Удалённые товары можно восстановить в течение 30 дней.':isReturn?'В каталоге пока нет товаров для выбора.':'Добавьте товар вручную или отсканируйте его код.'}</Label></Card>}

 </>}
 {page==='Поставщики'&&access==='admin'&&<SupplierPanel store={store} busy={busy||pendingCount>0} onSave={saveStock}/>}
 {page==='Передачи'&&transferDestination&&!!transferError&&<Label>{transferError}</Label>}
 {page==='Передачи'&&transferDestination&&transferPanel&&<Modal visible transparent animationType="fade" onRequestClose={()=>setTransferPanel(undefined)}>
  <View style={styles.modalScrim}><View style={{width:'100%',maxWidth:620,maxHeight:'90%',backgroundColor:C.bg,borderRadius:16,overflow:'hidden'}}>
   <ScrollView style={{flexShrink:1}} contentContainerStyle={styles.content}>
    {transferPanel==='notifications'?<TransferPush key={currentBranch}/>:
     <IncomingTransfersPanel transfers={incoming} products={store.products} canAccept={access==='admin'} busy={busy||pendingCount>0||connection().offline}
      onSave={async command=>{const saved=await saveStock(command);if(saved)setTransferPanel(undefined);else void refreshTransfers();return saved;}} onRefresh={()=>void refreshTransfers()}/>}
   </ScrollView>
   <View style={styles.formFooter}><Button secondary title="Закрыть" onPress={()=>setTransferPanel(undefined)}/></View>
  </View></View>
 </Modal>}
 {page!=='Передачи'&&!!transferDestination&&!!incoming.length&&<Card><Row title={'Новые передачи: '+incoming.length} sub="Посмотрите товары перед приёмкой" value="Открыть" onPress={()=>{navigate('Передачи');setTransferPanel('incoming');}}/></Card>}
 {page==='Долги'&&<><View style={styles.actions}><Button secondary={side!=='receivable'} title="Нам должны" onPress={()=>setSide('receivable')}/><Button secondary={side!=='payable'} title="Мы должны" onPress={()=>setSide('payable')}/><ActionMenu compact accessibilityLabel="Действия списка долгов" items={[{icon:'chart',label:'Сводка долгов',onPress:()=>setDebtSummaryOpen(true)},{icon:'plus',label:side==='receivable'?'Добавить долг клиента':'Добавить наш долг',onPress:()=>open('debt',{side})},
  ...(showPeerDebt?[{icon:'plus' as const,label:'Начальный долг филиала',disabled:branchPaymentUnavailable,onPress:()=>open('branchDebtOpening')}]:[]),
  ...(showLocalBranchDebt||showPeerDebt&&peerDebt?[{icon:'draft' as const,label:'Ведомость · '+peerBranchName,
   onPress:()=>setSelectedDebtAccount(showPeerDebt?receivableBranchAccountId:payableBranchAccountId)}]:[])]}/></View><View style={styles.actions}><Button secondary={!!debtRange} title="Все даты" onPress={()=>setDebtRange(null)}/>{([['day','День'],['week','Неделя'],['month','Месяц'],['year','Год']] as const).map(([key,label])=><Button key={key} secondary title={label} onPress={()=>setDebtRange(reportPeriodBounds(key,today,today))}/>)}</View><View style={[styles.actions,{alignItems:'flex-end'}]}><View style={{flex:1,minWidth:145}}><DateTimeField label="Срок с даты" date={debtRange?.since||today} time="00:00" showTime={false} onChange={value=>setDebtRange(current=>({since:value,until:current&&current.until>=value?current.until:value}))}/></View><View style={{flex:1,minWidth:145}}><DateTimeField label="По дату" date={debtRange?.until||today} time="00:00" showTime={false} onChange={value=>setDebtRange(current=>({since:current&&current.since<=value?current.since:value,until:value}))}/></View></View><Label>{debtRange?'Срок погашения: '+debtRange.since+' — '+debtRange.until:'Показаны долги за все даты'}</Label><View style={[styles.actions,{alignItems:'center'}]}>
 <View style={{flex:1,minWidth:170}}><TextInput placeholderTextColor={C.muted} accessibilityLabel="Поиск человека в долгах" placeholder="Имя или номер телефона" value={search} onChangeText={setSearch} style={styles.input}/></View>
 <ActionMenu compact title={debtOrder==='balance'?'По сумме':'А–Я'} accessibilityLabel="Сортировка долгов" items={[
  {icon:debtOrder==='balance'?'check':'arrows',label:'По сумме · сначала большие',onPress:()=>setDebtOrder('balance')},
  {icon:debtOrder==='alphabetical'?'check':'arrows',label:'По имени · А–Я',onPress:()=>setDebtOrder('alphabetical')},
 ]}/>
</View>
 {showLocalBranchDebt&&Object.values(store.branchDebtRequests??{}).map(request=><Card key={request.id}>
  <Row title={request.kind==='opening'?'Начальный долг от филиала '+peerBranchName:'Оплата ожидает подтверждения'}
   sub={request.note||undefined} value={format(request.amount)}/>
  {request.kind==='opening'&&<Button secondary title="Принять долг" disabled={branchPaymentUnavailable}
   onPress={()=>void saveStock({type:'branchDebtOpeningAccept',requestId:request.id})}/>}
 </Card>)}
 {showPeerDebt&&peerDebt?.requests?.map(request=><Card key={request.id}>
  <Row title={request.kind==='opening'?'Начальный долг ожидает принятия':'Заявка на погашение от филиала '+peerBranchName}
   sub={request.kind==='payment'?[request.paymentMethod==='cash'?'Наличные':'Перевод',request.note].filter(Boolean).join(' · '):request.note||undefined}
   value={format(request.amount)}/>
  {request.kind==='payment'&&<View style={styles.actions}>
   <Button title="Подтвердить оплату" disabled={busy||pendingCount>0||connection().offline}
    onPress={()=>void saveStock({type:'branchDebtPaymentDecision',requestId:request.id,accept:true})}/>
   <Button secondary title="Отклонить заявку" disabled={busy||pendingCount>0||connection().offline}
    onPress={()=>void saveStock({type:'branchDebtPaymentDecision',requestId:request.id,accept:false})}/>
  </View>}
 </Card>)}
 {showPeerDebt&&peerDebtError&&<Label>Баланс второго филиала временно недоступен.</Label>}
 {showPeerDebt&&!peerDebtError&&!peerDebt&&<Label>Загружаем долг филиала…</Label>}
 {!debts.length&&(!showPeerDebt||peerDebt||peerDebtError)&&<Card><Title>Долги не найдены</Title><Label>{search?'Попробуйте другое имя или номер.':'Нет долгов для выбранного фильтра.'}</Label></Card>}<Label>Погашенных долгов: {store.debts.filter(d=>d.side===side&&d.paid===d.total).length}</Label></>}
 {page==='Контакты'&&<><View style={styles.actions}><Button icon="plus" title="Новый контакт" onPress={()=>open('contact')}/>{access==='admin'&&<ActionMenu compact accessibilityLabel="Действия контактов" items={[{icon:'restore',label:'Импорт контактов',onPress:()=>{setError('');setContactImportOpen(true);}}]}/>}</View><TextInput placeholderTextColor={C.muted} placeholder="Имя или номер" accessibilityLabel="Поиск контактов" style={styles.input} value={search} onChangeText={setSearch}/>{!store.contacts.some(c=>!c.archived)&&<Label>Здесь будут ваши контакты.</Label>}</>}
 {page==='Отчёты'&&access==='admin'&&<ReportsPanel t={t} expenseBusy={busy||pendingCount>0||connection().offline} onDeleteExpense={m=>saveStock({type:'expenseVoid',expenseId:m.id,expectedMovement:m})} expenses={periodMovements.filter(m=>m.kind==='expense')} onAddExpense={()=>open('expense')} onEditExpense={m=>{expenseOriginal.current=m;open('expenseEdit',{amount:String(m.expense/100),category:m.category,note:m.title,date:day(new Date(m.at))});}} chart={chart} salesDays={report.salesDays} period={period} setPeriod={setPeriod} reportSince={reportSince} reportUntil={reportUntil} setReportSince={updateReportSince} setReportUntil={updateReportUntil} monthly={reportMonthly} onExport={()=>void exportData({...store,movements:periodMovements},'csv').catch(fail)}/>}
 {page==='Документы'&&<><Card><View style={{flexDirection:'row',alignItems:'center',gap:8}}><TextInput placeholderTextColor={C.muted} accessibilityLabel="Поиск документа" placeholder={documentTab==='trash'?'Номер или дата':'Номер, имя или название'} value={documentSearch} onChangeText={value=>{setDocumentSearch(value);setDocumentPage(1);}} style={[styles.input,{flex:1,minWidth:0}]}/><ActionMenu compact accessibilityLabel="Выбрать вид документов" items={(Object.keys(documentTabLabels) as DocumentTab[]).filter(id=>access==='admin'||(id!=='receipt'&&id!=='transfer'&&id!=='trash')).map(id=>({icon:id==='receipt'?'intake':'draft',label:(documentTab===id?'✓ ':'')+documentTabLabels[id],onPress:()=>{if(id!==documentTab&&(id==='trash'||documentTab==='trash'))setDocumentSearch('');setDocumentTab(id);setDocumentPage(1);}}))}/></View><View style={[styles.actions,{alignItems:'center',flexWrap:'wrap'}]}>
  <Label>Тип: {documentTabLabels[documentTab]}</Label>
  <Button secondary title={documentDateOpen?'Свернуть даты':'По дате'} onPress={()=>setDocumentDateOpen(open=>!open)}/>
  {documentRange&&<>
   <Label>{documentRange.since.split('-').reverse().join('.')} — {documentRange.until.split('-').reverse().join('.')}</Label>
   <Button secondary title="Все даты" onPress={()=>{setDocumentRange(null);setDocumentPage(1);}}/>
  </>}
 </View>
 {documentDateOpen&&<View style={[styles.actions,{flexWrap:'wrap'}]}>
  <View style={{flex:1,minWidth:120}}><DateTimeField label="С даты" date={documentRange?.since??today} time="00:00" showTime={false} onChange={date=>changeDocumentDate('since',date)}/></View>
  <View style={{flex:1,minWidth:120}}><DateTimeField label="По дату" date={documentRange?.until??today} time="00:00" showTime={false} onChange={date=>changeDocumentDate('until',date)}/></View>
 </View>}{!matchingDocuments.length&&<Label>Документы не найдены.</Label>}{pagedDocuments.map(m=>{
  const sale=m.kind==='sale',number=movementDocumentNumber(m),date=day(new Date(m.at));
  return <View key={m.id} style={{gap:8,borderBottomWidth:1,borderBottomColor:C.line,paddingBottom:8,flexDirection:'row',alignItems:'center'}}>
   <View style={{flex:1,minWidth:0}}>
    {m.documentHidden?<Row title={number} sub={date}/>:<Row title={number} sub={`${m.title} · ${m.customerName||''} · ${date}`} value={sale?format(m.revenue):'Открыть'} onPress={sale?()=>setSelectedSale(m.id):()=>setStockDocument(m.id)}/>}
   </View>
   {access==='admin'&&(m.documentHidden
    ?<Button secondary title="Восстановить" disabled={busy} onPress={()=>void changeDocumentVisibility(m.id,false)}/>
    :<ActionMenu accessibilityLabel={'Действия документа '+number} items={[{icon:'trash',label:'Удалить документ',destructive:true,disabled:busy,onPress:()=>hideDocument(m.id,number)}]}/>)}
  </View>;
 })}{matchingDocuments.length>documentPageSize&&<DocumentPagination page={shownDocumentPage} pages={documentPages} total={matchingDocuments.length} onChange={setDocumentPage}/>}</Card></>}
 {page==='Бот'&&<><Card><Title>Помощник по долгам</Title><Label>Сводка актуальна при открытии приложения. Локальные уведомления показывают конкретный товар при достижении минимального остатка. Автоматические сообщения WhatsApp настраиваются администратором.</Label><Button title="Разрешить уведомления" onPress={()=>enableReminders().then(()=>reconcile(store)).then(()=>setToast('Уведомления включены')).catch(fail)}/>{notice&&<Text style={{color:C.red}}>{notice}</Text>}</Card><Card><Title>Низкий остаток товаров · {lowStock.length}</Title>{lowStock.length?lowStock.map(p=><View key={p.id} style={{gap:6}}><Row title={p.name} sub={`Осталось ${p.stock} ${p.unit||'шт.'}; порог уведомления — ${p.minimum}`} value="Нужно пополнить"/>{access==='admin'&&<Button secondary title="Изменить порог напоминания" onPress={()=>open('productEdit',{productId:p.id,name:p.name,code:p.code,article:p.article||'',category:p.category,price:String(p.price/100),cost:String(p.cost/100),qty:String(p.stock),minimum:String(p.minimum),unit:p.unit||'шт.',photoUri:p.photoUri||''})}/>}</View>):<Label>Нет товаров на минимальном остатке.</Label>}{access==='user'&&<Label>Порог остатка может изменить только администратор в параметрах товара.</Label>}</Card>{(['receivable','payable'] as const).map(side=>{const items=dueDebts.filter(d=>d.side===side),expanded=reminderGroups[side],title=side==='receivable'?'Нам должны':'Мы должны';return <View key={side} style={{gap:8}}><Card><Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{expanded}} onPress={()=>setReminderGroups(current=>({...current,[side]:!current[side]}))} style={{flexDirection:'row',alignItems:'center',gap:12,minHeight:44}}><View style={{flex:1}}><Title>{title}</Title><Label>{items.length?`Напоминаний: ${items.length}`:'Нет напоминаний'}</Label></View><Text style={{color:C.green,fontSize:24}}>{expanded?'−':'+'}</Text></Pressable></Card>{expanded&&items.map(d=><View key={d.id}>{debtCard(d)}</View>)}</View>;})}</>}
 {page==='Журнал операций'&&access==='admin'&&<><Card><Title>Журнал операций</Title><Label>Продажи, возвраты, приёмки, расходы и оплаты текущего филиала. Нажмите на операцию с документом, чтобы открыть его.</Label><Field label="Поиск по номеру, названию или дате" value={journalSearch} onChange={setJournalSearch}/><Label>Найдено: {journalMovements.length}</Label><Button secondary title="Экспорт всех операций CSV" onPress={()=>void exportData(store,'csv').catch(fail)}/></Card>{!journalMovements.length&&<Card><Label>Операции не найдены.</Label></Card>}</>}
 {page==='История'&&<><Card><Title>История изменений</Title><Label>Последние 250 записей: товары, цены, склад, документы и долги. Автор указан по логину. Время показано по Бишкеку.</Label></Card>{!activity.length&&<Card><Label>Изменения появятся здесь после сохранения правки товара или долга.</Label></Card>}</>}
 {page==='Пароль'&&<View style={{width:'100%',maxWidth:740}}><PasswordSettings/></View>}
 {page==='WhatsApp'&&access==='admin'&&<WhatsAppSettings/>}
 {page==='Сотрудники'&&access==='admin'&&<StoreAdmin mode="staff" onChanged={()=>void reload()}/>}
 {page==='Копии'&&access==='admin'&&<StoreAdmin mode="backups" onChanged={()=>void reload()}/>}
 {page==='Ещё'&&<View style={{width:'100%',maxWidth:desktop?undefined:640,alignSelf:'center',flexDirection:desktop?'row':'column',flexWrap:desktop?'wrap':'nowrap',alignItems:'flex-start',gap:16}}>
  <View style={{width:desktop?undefined:'100%',flexBasis:desktop?(width>=1200?'31%':'46%'):undefined,flexGrow:desktop?1:0,minWidth:0}}><MoreGroup title="Работа" items={[{title:'Долги',icon:'arrows',onPress:()=>navigate('Долги')},{title:'Возврат',icon:'arrows',onPress:()=>navigate('Возврат')},{title:'Контакты',icon:'person',onPress:()=>navigate('Контакты')},{title:'Документы A4',icon:'draft',onPress:()=>navigate('Документы')},{title:'Напоминания',icon:'bell',onPress:()=>navigate('Бот')},{title:'Записать расход',icon:'plus',onPress:()=>open('expense')}]}/></View>
  <View style={{width:desktop?undefined:'100%',flexBasis:desktop?(width>=1200?'31%':'46%'):undefined,flexGrow:desktop?1:0,minWidth:0}}><MoreGroup title="Учёт" items={[...(access==='admin'?[{title:'Отчёты',icon:'chart',onPress:()=>navigate('Отчёты')},{title:'Журнал операций',icon:'journal',onPress:()=>navigate('Журнал операций')}]:[]),{title:'История изменений',icon:'restore',onPress:()=>navigate('История')},...(transferDestination?[{title:'Передачи',icon:'arrows',count:incoming.length,onPress:()=>{navigate('Передачи');void refreshTransfers();}}]:[]),...(access==='admin'?[{title:'Поставщики',icon:'box',onPress:()=>navigate('Поставщики')},{title:'Сотрудники',icon:'person',onPress:()=>navigate('Сотрудники')},{title:'Резервные копии',icon:'draft',onPress:()=>navigate('Копии')},{title:'WhatsApp-бот',icon:'bell',onPress:()=>navigate('WhatsApp')}]:[])]}/></View>
  <View style={{width:desktop?undefined:'100%',flexBasis:desktop?(width>=1200?'31%':'46%'):undefined,flexGrow:desktop?1:0,minWidth:0}}><MoreGroup title="Настройки" items={[{title:'Поиск товаров',icon:'search',onPress:()=>setSettingsSection('Поиск товаров')},{title:'Оформление',icon:'image',onPress:()=>setSettingsSection('Оформление')},{title:'Аккаунт',icon:'person',onPress:()=>setSettingsSection('Аккаунт')},...(access==='admin'?[{title:'Название магазина',icon:'box',onPress:()=>setSettingsSection('Название магазина')},{title:'Курс доллара',icon:'chart',onPress:()=>setSettingsSection('Курс доллара')},{title:'Реквизиты документов',icon:'draft',onPress:()=>setSettingsSection('Реквизиты документов')},{title:'Папка резервных копий',icon:'restore',onPress:()=>setSettingsSection('Папка резервных копий')}]:[]),{title:'Изменить мой пароль',icon:'lock',onPress:()=>navigate('Пароль')}]}/></View>
  {branches.length>1&&<Card><Title>Филиал</Title><Label>Выберите филиал.</Label><View style={styles.actions}>{branches.map(b=><Button key={b.id} title={b.id===selectedBranchId()?store.name:b.name} secondary={b.id!==selectedBranchId()} disabled={busy||loading} onPress={()=>void switchBranch(b.id)}/>)}</View></Card>}
 </View>}
 </View>}/>
 {isCounter&&showScrollTop&&<Pressable accessibilityRole="button" accessibilityLabel="Вернуться наверх списка товаров" onPress={scrollToTop} style={({pressed})=>({position:'absolute',right:18,bottom:16,width:48,height:48,borderRadius:24,backgroundColor:C.green,alignItems:'center',justifyContent:'center',elevation:6,opacity:pressed?.7:1})}><Text style={{color:C.onAccent,fontSize:28,lineHeight:32}}>↑</Text></Pressable>}
 </View></View></View>{isCounter&&wideCart&&<CartButton {...cartWidgetProps} headerAction={isTransfer?undefined:catalogSettings} panel/>}</View>
 <Modal visible={page==='Ещё'&&!!settingsSection} transparent animationType="fade" onRequestClose={()=>setSettingsSection('')}>
  <View style={styles.modalScrim}><View style={{width:'100%',maxWidth:680,maxHeight:'90%',alignSelf:'center',backgroundColor:C.bg,borderRadius:18,overflow:'hidden'}}>
   <View style={styles.header}><Title>{settingsSection}</Title><Pressable accessibilityRole="button" accessibilityLabel="Закрыть настройки" onPress={()=>setSettingsSection('')} style={{padding:15}}><Icon name="close" color={C.muted}/></Pressable></View>
   <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>{settingsSection==='Оформление'&&<ThemeSettings/>}{settingsSection==='Поиск товаров'&&<Card><View style={{flexDirection:'row',alignItems:'center',gap:12}}><View style={{flex:1}}><Title>Автофокус поиска</Title><Label>На компьютере курсор сразу в строке поиска при открытии каталога.</Label></View><Switch accessibilityLabel="Автофокус поиска товаров" disabled={!searchPreferenceReady} value={searchAutofocus} onValueChange={changeSearchAutofocus}/></View></Card>}{access==='admin'&&settingsSection==='Название магазина'&&<StoreNameSettings key={store.name} name={store.name} busy={busy||pendingCount>0||connection().offline} onSave={(name,expected)=>{operation.current=randomUUID();void commit({type:'storeName',name,expected},false);}}/>}{access==='admin'&&settingsSection==='Курс доллара'&&<DollarRateSettings key={store.dollarRate??'no-rate'} rate={store.dollarRate} busy={busy||pendingCount>0||connection().offline} onSave={(rate,expected)=>{operation.current=randomUUID();void commit({type:'dollarRate',rate,expected},false);}}/>}{access==='admin'&&settingsSection==='Реквизиты документов'&&<ReceiptSettings key={JSON.stringify(store.receiptDetails||{})} details={store.receiptDetails||{address:'',instagram:''}} busy={busy||pendingCount>0||connection().offline} onSave={(details,expected)=>{operation.current=randomUUID();void commit({type:'receiptDetails',...details,expected},false);}}/>}{settingsSection==='Аккаунт'&&<><Title>Аккаунт</Title><Label>{login}</Label><Label>Роль: {access==='admin'?'Администратор':'Пользователь'}. Данные магазина синхронизируются с Supabase.</Label><Button secondary title="Выйти" onPress={()=>{if(archiveQueue.current.size){setToast('Дождитесь синхронизации корзины товаров.');return;}if(pendingCount){Alert.alert('Сначала проверьте операции','Есть запросы без подтверждения сервера.');return;}void clearReminders().then(clearLocal).then(()=>supabase.auth.signOut({scope:'local'})).then(({error})=>{if(error)fail(error);}).catch(fail);}}/></>}{access==='admin'&&settingsSection==='Папка резервных копий'&&currentBranch&&<BackupLocation key={currentBranch} org={currentBranch}/>}</ScrollView>
  </View></View>
 </Modal>
 {labelProduct&&<ProductLabelPreview key={labelProduct.id} product={{...labelProduct,priceText:format(labelProduct.price)}} saveGenerated onGenerate={saveProductBarcode} onClose={()=>setLabelProductId('')}/>}
 {historyProductId&&access==='admin'&&store.products.find(p=>p.id===historyProductId)&&<ProductHistory key={historyProductId} product={store.products.find(p=>p.id===historyProductId)!} store={store} onClose={()=>setHistoryProductId('')}/>}
 {isTransfer&&transferCheckout&&transferDestination&&<Modal visible transparent animationType="fade" onRequestClose={()=>{if(!busy)setTransferCheckout(false);}}>
  <View style={styles.modalScrim}><View style={{width:'100%',maxWidth:680,maxHeight:'90%',alignSelf:'center'}}>
   <ScrollView><Card><Title>Передача в «{transferDestination.name}»</Title>
    {isOshTransfer?<><Row title="В погашение долга" value={format(Math.min(transferTotal,oshDebtBalance))}/>
     {transferTotal>oshDebtBalance&&<Row title="Долг Кара-Суу перед Ошем" value={format(transferTotal-oshDebtBalance)}/>}</>:
    <><Label>Условия оплаты</Label>
    <View style={[styles.actions,{flexWrap:'wrap'}]}>
     {[false,true].map(onCredit=><Pressable key={String(onCredit)} accessibilityRole="radio"
      accessibilityState={{checked:onCredit===transferOnCredit,disabled:busy||pendingCount>0}}
      disabled={busy||pendingCount>0} onPress={()=>setTransferOnCredit(onCredit)}
      style={[styles.chip,onCredit===transferOnCredit&&styles.chipActive]}>
      <Text style={{color:onCredit===transferOnCredit?C.onAccent:C.ink,fontWeight:'600'}}>{transferTermsLabel(onCredit)}</Text>
     </Pressable>)}
    </View></>}
    {transferRows.map(({product,qty,transferUnitPrice,transferPriceTier})=><View key={product.id} style={styles.documentLine}><Row title={product.name}
     sub={(isOshTransfer?'':'Закупочная '+format(product.cost)+' · ')+transferPriceLabel(transferPriceTier)+' · '+qty+' × '+format(transferUnitPrice)} value={format(qty*transferUnitPrice)}/></View>)}
    <Row title="Итого по передаче" value={format(transferTotal)}/>{transferTotalTooLarge&&<Label>Сумма передачи превышает допустимый предел.</Label>}
    {!isOshTransfer&&transferOnCredit&&<Label>{transferTotal>0?'Долг будет начислен при приёмке товара.':'Укажите положительную сумму для передачи в долг.'}</Label>}
    {!!error&&<Label>{error}</Label>}
    <View style={styles.actions}><Button secondary title="Назад к корзине" disabled={busy} onPress={()=>setTransferCheckout(false)}/>
     <Button title="Отправить товары" disabled={busy||pendingCount>0||connection().offline||transferTotalTooLarge||(!isOshTransfer&&transferOnCredit&&transferTotal<=0)||!transferRows.length||transferRows.some(({product,qty,priceError})=>!!priceError||product.archived||qty>product.stock||qty>1_000_000||qty<1)}
      onPress={()=>void saveStock({type:'branchTransferSend',onCredit:!isOshTransfer&&transferOnCredit,lines:transferRows.map(({product,qty,transferUnitPrice,transferPriceTier})=>({productId:product.id,qty,transferUnitPrice,transferPriceTier}))}).then(ok=>{if(ok){setTransferCart({});setTransferOrder([]);setTransferPrices({});setTransferTier('wholesale');setTransferOnCredit(true);setTransferCheckout(false);}})}/>
    </View></Card></ScrollView>
  </View></View>
 </Modal>}
 {receiptCheckout&&access==='admin'&&<ReceiptCheckout store={store} costs={receiptCostEdits} onCostChange={(id,value)=>setReceiptCostEdits(current=>({...current,[id]:value}))} onImport={importReceiptItems} onRemove={removeReceiptItem} items={receiptRows.map(row=>({...row,product:row.isNew?(receiptProducts.find(p=>p.id===row.product.id)||row.product):row.product}))} busy={busy} blocked={pendingCount>0||connection().offline} onQuantityChange={cartWidgetProps.onChangeQty} onClose={()=>setReceiptCheckout(false)} onConfirm={async command=>{const ok=await saveStock(command);if(ok){setReceiptCart({});setReceiptOrder([]);setReceiptCheckout(false);}return ok;}}/>}
 <Modal visible={gridInputOpen} transparent animationType="fade" onRequestClose={()=>setGridInputOpen(false)}><View style={styles.modalScrim}><View style={{width:'100%',maxWidth:380,alignSelf:'center'}}><Card><Title>Карточек в ряду</Title><Label>Укажите целое число от 4 до 8.</Label><TextInput accessibilityLabel="Количество карточек в ряду" keyboardType="number-pad" value={gridInput} onChangeText={setGridInput} style={styles.input}/><View style={styles.actions}><Button secondary title="Отмена" onPress={()=>setGridInputOpen(false)}/><Button title="Сохранить" disabled={!/^[4-8]$/.test(gridInput)} onPress={()=>{setProductGridColumns(Number(gridInput) as ProductGridColumns);setGridInputOpen(false);}}/></View></Card></View></View></Modal>
 {productImportOpen&&access==='admin'&&<ProductImportPanel store={store} categories={catalogCategories} expectedCategories={store.catalogCategories??null} busy={busy} saveError={error} blocked={connection().offline||pendingCount>0} onClose={()=>setProductImportOpen(false)} onSave={saveStock}/>}
 {transferHistoryOpen&&page==='Передачи'&&access==='admin'&&currentBranch&&transferDestination&&<TransferHistory key={currentBranch}
  branch={currentBranch} peerName={transferDestination.name} debtBalance={oshDebtBalance} blocked={busy||pendingCount>0||connection().offline}
  onClose={()=>setTransferHistoryOpen(false)} onCancel={cancelTransfer} onReturn={saveStock}
  onEditReceipt={row=>{setTransferHistoryOpen(false);setAcceptedTransfer({...row,from:currentBranch===oshBranchId?karaBranchId:oshBranchId});}}/>}
 {acceptedTransfer&&page==='Передачи'&&access==='admin'&&<IncomingTransfersPanel key={acceptedTransfer.id}
  accepted={acceptedTransfer} transfers={[]} products={store.products} canAccept busy={busy||pendingCount>0||connection().offline}
  onSave={saveStock} onRefresh={()=>void refreshTransfers()} onClose={()=>setAcceptedTransfer(undefined)}/>}
 {contactImportOpen&&access==='admin'&&<ContactImportPanel contacts={store.contacts} busy={busy} saveError={error} blocked={connection().offline||pendingCount>0} onClose={()=>setContactImportOpen(false)} onSave={saveStock}/>}
 {photoPreview&&<ProductPhotoPreview {...photoPreview} localAccountId={photoProductId?accountId:undefined} onClose={()=>setPhotoPreview(null)}/>}
 {photoSearchOpen&&catalogScreen&&<PhotoSearch key={currentBranch} products={photoSearchProducts} index={photoIndex} accountId={accountId} onClose={()=>setPhotoSearchOpen(false)} onSelect={product=>{
  setPhotoSearchOpen(false);setProductCategory('');setSearch(product.name);setPhotoProductId(product.id);listRef.current?.scrollToOffset({offset:0,animated:false});
 }}/>}
 {catalogExportOpen&&<CatalogExport products={store.products} categories={catalogCategories} storeName={store.name} onClose={()=>setCatalogExportOpen(false)}/>}
 {access==='admin'&&<CatalogCategoriesEditor visible={categoriesOpen} categories={catalogCategories} legacyCategories={canRecoverCategories?legacyCategories:undefined} onClose={()=>setCategoriesOpen(false)} onSave={saveCategories}/>}
 {activityContact&&<ContactActivity key={activityContact.id} store={store} contact={activityContact} branch={branches.find(branch=>branch.id===currentBranch)?.name||''} receivable={contactBalances.get(activityContact.id)?.receivable||0} payable={contactBalances.get(activityContact.id)?.payable||0} onHistory={side=>{setActivityContactId('');setSelectedDebtAccount(side+':contact:'+activityContact.id);}} onClose={()=>setActivityContactId('')}/>}
   {debtSummaryOpen&&<DebtSummary store={store} branch={branches.find(branch=>branch.id===currentBranch)?.name||''} onClose={()=>setDebtSummaryOpen(false)}/>}
   {!!selectedDebtAccount&&<DebtHistory key={selectedDebtAccount} store={isPeerStatement?peerLedger:store} accountId={selectedDebtAccount}
    branchAccount={branchStatement} admin={access==='admin'} busy={branchStatement?branchPaymentUnavailable:busy} onAdd={(contactId,side)=>{setSelectedDebtAccount('');open('debt',{contactId,side});}} onEditDebt={editDebt} onEditPayment={editPayment} onEditSale={m=>editSale(m.id,m.documentNumber||m.title)} onDocument={m=>{setSelectedDebtAccount('');showSaleDocument(m.id);}} onReturn={m=>openReturn(m)} onDelete={deleteDebtOperation} onClose={()=>setSelectedDebtAccount('')} onPayment={payAccount} onSale={contactId=>{setEditingSale(null);resetCart();setSaleContactId(contactId);setSelectedDebtAccount('');navigate('Продажи');}}/>}
   {returnCheckout&&<ReturnCheckout store={store} items={returnRows} busy={busy} blocked={pendingCount>0||connection().offline} error={error} onClose={()=>setReturnCheckout(false)} onConfirm={async command=>{if(await commit(command,false)){returnCartOperation.current='';setReturnCheckout(false);setReturnCart({});setReturnOrder([]);}}}/>}
   {returningSale&&<SaleReturn key={returningSale.sale.id} store={store} sale={returningSale.sale} all={returningSale.all} busy={busy} error={error} onClose={()=>setReturningSale(null)} onConfirm={command=>void commit(command,false)}/> }
   {stockPreview&&<Modal visible transparent={!fullReceipt} animationType="fade" onRequestClose={closeStockDocument}>
    <View style={fullReceipt?{flex:1,backgroundColor:C.bg}:styles.modalScrim}><SafeAreaView style={fullReceipt?{flex:1}:{width:'100%',maxWidth:desktop?794:720,maxHeight:'92%',backgroundColor:C.bg,borderRadius:16}}>
     <ScrollView style={fullReceipt?{flex:1}:undefined} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}><Card>
      {correctingReceipt?<ReceiptCorrection key={correctingReceipt.id} receipt={correctingReceipt} products={store.products}
       busy={busy} onClose={()=>setCorrectingReceipt(undefined)} onSave={saveStock}/>:<>
      <Title>{stockPreview.stockDocument?.title} · {stockPreview.number}</Title><Label>{stockPreview.stockDocument?.party}</Label>{!!stockPreview.currencyNotice&&<Label>{stockPreview.currencyNotice}</Label>}
      {!demoMode&&canEditReceiptProducts&&stockMovement?.stockDocument==='supplierReceipt'&&
       <Button secondary disabled={busy||!!priceDraft||pendingCount>0||connection().offline} title="Исправить накладную" onPress={()=>setCorrectingReceipt(stockMovement)}/>}
      {stockPreview.lines.map((line,index)=><View key={line.productId+':'+index} style={styles.documentLine}><Row key={line.productId+':'+index} title={line.name} sub={line.transferUnitPrice!==undefined?transferPriceLabel(line.transferPriceTier)+' · '+stockMoney.format(line.price)+' за ед.':undefined} value={line.qty+' '+(line.unit||'шт.')}/>
       {canEditReceiptProducts&&(()=>{
        const product=productById.get(line.productId);
        if(!product||product.archived)return null;
        const prices=priceDraft?.values[product.id];
        return <View style={{flexDirection:'row',alignItems:'flex-start',gap:10}}>

         <Pressable accessibilityRole="button" accessibilityLabel={'Фото · '+product.name} disabled={busy}
          style={{width:64,minHeight:64,alignItems:'center',justifyContent:'center',backgroundColor:C.mint,borderRadius:10}}
          onPress={()=>Platform.OS==='web'?void editReceiptPhoto(product,false):Alert.alert('Выбрать фото',undefined,[
           {text:'Камера',onPress:()=>void editReceiptPhoto(product,true)},
           {text:'Галерея',onPress:()=>void editReceiptPhoto(product,false)},
           {text:'Отмена',style:'cancel'},
          ])}>
          {product.photoUri?<ProductPhoto uri={product.photoUri} name={product.name} size={56} fit="contain"/>:<Icon name="camera" color={C.green}/>}
         </Pressable>
         {prices&&<View style={{flex:1,minWidth:0,gap:6}}>
         {stockMovement?.stockDocument==='supplierReceipt'&&<Label>Закупочная по накладной · {documentMoney({currency:'KGS'}).format(line.cost)} за ед.</Label>}
         <View style={{flexDirection:'row',gap:8}}>
         {(['price','dealerPrice'] as const).map(key=><View key={key} style={{flex:1,minWidth:0,gap:3}}><Label>{key==='price'?'Оптовая':'Дилерская'}</Label><TextInput keyboardType="decimal-pad" editable={!busy} style={[styles.input,{minHeight:38,paddingHorizontal:7,paddingVertical:4}]}
          accessibilityLabel={key==='price'?'Оптовая цена, сом':'Дилерская цена, сом'} value={prices[key]}
          onChangeText={value=>setDocumentPrices(current=>current&&{...current,values:{...current.values,[product.id]:{...current.values[product.id],[key]:value}}})}/></View>)}
         </View></View>}
        </View>;
       })()}
      </View>)}
      {stockPreview.stockDocument?.showAmounts&&<Row title="Итого" value={stockMoney.format(stockPreview.total)}/>}{stockPreview.remaining>0&&<><Row title="Оплачено при приёмке" value={stockMoney.format(stockPreview.initialPaid)}/><Row title="В долг по накладной" value={stockMoney.format(stockPreview.remaining)}/></>}
      {canEditReceiptProducts&&<Button secondary disabled={busy} title={priceDraft?'Сохранить цены':'Установить цену'}
       onPress={()=>{if(priceDraft){void saveReceiptProductPrices();return;}
        const values=Object.fromEntries(stockPreview.lines.flatMap(line=>{
         const product=productById.get(line.productId);
         return product&&!product.archived?[[product.id,{price:String(product.price/100),dealerPrice:String((product.dealerPrice??0)/100)}]]:[];
        }));
        setDocumentPrices({id:stockDocument,values});
       }}/>}
      <View style={styles.actions}><Button title="Печать A4" onPress={()=>void outputReceipt(stockPreview,'print').catch(fail)}/><Button secondary title="Поделиться A4" onPress={()=>void outputReceipt(stockPreview,'share').catch(fail)}/></View>
     </>}
     </Card></ScrollView>
     <View style={styles.formFooter}><Button secondary title="Закрыть" disabled={busy} onPress={closeStockDocument}/></View>
    </SafeAreaView></View>
   </Modal>}
   <Modal visible={page==='Документы'&&!!activeSale} transparent animationType="fade" onRequestClose={()=>{if(!docBusy)setSelectedSale('');}}><View style={styles.modalScrim}><View style={{backgroundColor:C.bg,borderRadius:16,maxHeight:'92%',width:'100%',maxWidth:desktop?794:960,alignSelf:'center',overflow:'hidden'}}><View style={styles.header}><Title>Просмотр документа</Title><Pressable accessibilityRole="button" accessibilityLabel="Закрыть документ" disabled={docBusy} style={{padding:15}} onPress={()=>setSelectedSale('')}><Icon name="close" color={C.muted}/></Pressable></View><ScrollView style={{flexShrink:1}} contentContainerStyle={styles.content}>{receiptError?<Card><Title>Не удалось открыть документ</Title><Label>{receiptError}</Label></Card>:activeReceipt?<><>{!!activeReceipt.currencyNotice&&<Label>{activeReceipt.currencyNotice}</Label>}<ReceiptView receipt={activeReceipt} busy={docBusy} onPrint={()=>void sendReceipt('print')} onThermal={width=>void sendReceipt('print',width===58?'thermal58':'thermal80')} onShare={()=>void sendReceipt('share')} onEdit={store.movements.find(m=>m.id===selectedSale)?.returnRevision?undefined:()=>{setSelectedSale('');editSale(selectedSale,activeReceipt.number);}}/></></>:<Card><Label>Документ не найден.</Label></Card>}</ScrollView></View></View></Modal>
  <Modal visible={lowStockOpen&&showStock} transparent animationType="fade" onRequestClose={()=>setLowStockOpen(false)}><View style={styles.modalScrim}><View style={{maxHeight:'88%',width:'100%',maxWidth:740,alignSelf:'center'}}><Card><View style={styles.calendarHeader}><View style={{flex:1}}><Title>Мало товара · {lowStock.length}</Title><Label>Список уже отфильтрован по минимальному остатку.</Label></View><Pressable accessibilityRole="button" accessibilityLabel="Закрыть список" onPress={()=>setLowStockOpen(false)} style={styles.calendarNav}><Text style={styles.calendarNavText}>×</Text></Pressable></View><ScrollView keyboardShouldPersistTaps="handled">{lowStock.map(p=><View key={p.id} style={{borderTopWidth:1,borderTopColor:C.line,paddingVertical:10,gap:8}}><View style={styles.productHead}><ProductPhoto uri={p.photoUri} name={p.name}/><View style={{flex:1,minWidth:0}}><Row title={p.name} sub={`${p.stock} ${p.unit||'шт.'} осталось · минимум ${p.minimum} · ${format(p.price)}`} value="Низкий остаток"/></View></View>{access==='admin'&&<Button secondary icon="plus" title="Пополнить остаток" onPress={()=>{setLowStockOpen(false);open('purchase',{productId:p.id,cost:String(p.cost/100)});}}/>}</View>)}{!lowStock.length&&<Label>Все товары выше установленного порога.</Label>}{access==='user'&&<Label>Просмотр доступен обеим ролям. Пополнить остаток может администратор.</Label>}</ScrollView><Button secondary title="Закрыть" onPress={()=>setLowStockOpen(false)}/></Card></View></View></Modal>
 {toast&&<View style={styles.toast}><Text style={{color:C.onAccent}}>{toast}</Text></View>}{cartPopup&&!wideCart&&<Pressable accessibilityRole="button" accessibilityLabel={`${cartPopup.product.name} добавлен в корзину. Количество ${cartPopup.quantity}`} onPress={()=>setCartPopup(null)} style={styles.cartPopup}><View style={styles.cartPopupIcon}><Icon name="bag" color="white"/></View><View style={{flex:1,minWidth:0,gap:3}}><Text style={styles.cartPopupTitle}>Добавлено в корзину</Text><Text numberOfLines={1} style={styles.cartPopupName}>{cartPopup.product.name}</Text><Text style={styles.cartPopupMeta}>Количество: {cartPopup.quantity} · {format(cartPopup.product.price)}</Text></View></Pressable>}{!desktop&&<View nativeID="crm-tab-bar" style={styles.nav}>{(['Главная','Продажи',...(access==='admin'?['Приёмка' as Page]:[]),'Товары','Ещё'] as Page[]).map(p=><Pressable accessibilityRole="tab" accessibilityState={{selected:page===p}} key={p} onPress={()=>navigate(p)} style={[styles.navItem,page===p&&{backgroundColor:C.mint}]}><Icon name={({'Главная':'home','Продажи':'bag','Приёмка':'intake','Возврат':'arrows','Товары':'box','Долги':'arrows','Ещё':'more'} as Record<string,string>)[p]||'more'} color={page===p?C.green:C.muted}/><Text style={{fontSize:11,color:page===p?C.green:C.muted,fontWeight:page===p?'700':'400'}}>{p}</Text></Pressable>)}</View>}
  <Modal visible={!!form&&!scan&&!scanChoice} transparent={desktop} animationType={desktop?"fade":Platform.OS==='web'?"none":"slide"} onRequestClose={()=>{if(!busy)setForm(null);}}><View style={desktop?styles.modalScrim:{flex:1}}><SafeAreaView style={[styles.root,desktop&&{width:'100%',maxWidth:(form==='checkout'||form==='product'||form==='productEdit'||form==='receiptProduct')?1180:design.desktop.form,alignSelf:'center',height:(form==='checkout'||form==='product'||form==='productEdit'||form==='receiptProduct')?'92%':undefined,maxHeight:'96%',borderRadius:18,overflow:'hidden',borderWidth:1,borderColor:C.line}]}><KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':'height'}><View style={styles.header}><Text style={styles.h1}>{({receiptProduct:'Товары для накладной',product:'Новый товар',productEdit:'Редактирование товара',photo:'Фото товара',contact:'Новый контакт',contactEdit:'Редактирование контакта',expense:'Расход',expenseEdit:'Редактирование расхода',debt:'Начальный долг',branchDebtOpening:'Начальный долг филиала '+peerBranchName,debtEdit:'Редактирование долга',paymentEdit:'Редактирование платежа',purchase:'Пополнение остатка',payment:'Оплата долга',accountPayment:isBranchPaymentForm?'Заявка на оплату филиалу':'Общая оплата долга',checkout:'Продажа'} as Record<string,string>)[form||'']}</Text><Pressable disabled={busy} style={{padding:15}} accessibilityLabel="Закрыть форму" onPress={()=>setForm(null)}><Icon name="close" color={C.muted}/></Pressable></View><ScrollView nativeID="crm-form-scroll" style={{flex:1,minHeight:0}} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
 {(form==='product'||form==='productEdit')&&productFields(v,change)}
 {form==='receiptProduct'&&<>
  {receiptFields.map((row,index)=><View key={row.id} style={{gap:10}}>
   <View style={[styles.actions,{justifyContent:'space-between'}]}><Title>Товар {index+1}</Title>{receiptFields.length>1&&<Button secondary disabled={busy} title="Убрать" onPress={()=>setReceiptFields(current=>current.filter(item=>item.id!==row.id))}/>}</View>
   {productFields(key=>row.values[key]||'',(key,value)=>changeReceiptField(row.id,key,value),row.id)}
  </View>)}
  <Button secondary icon="plus" title="Ещё товар" disabled={busy||receiptFields.length>=receiptFieldLimit.current} onPress={()=>{const row=newReceiptFields();setReceiptFields(current=>[...current,row]);}}/>
 </>}
 {form==='photo'&&<Card><PhotoEditor uri={v('photoUri')} busy={busy} onPick={camera=>void choosePhoto(camera)} onRemove={()=>change('photoUri','')}/></Card>}
 {(form==='contact'||form==='contactEdit')&&<>{input('name','Имя / организация')}<Field label="Телефон +996…" value={v('phone')} onChange={x=>{change('phone',x);setPhoneChoices([]);}}/>{Platform.OS!=='web'&&<Button secondary title={pickingPhone?'Открываем контакты…':'Выбрать из телефона'} disabled={pickingPhone} onPress={()=>void chooseDeviceContact()}/>}{phoneChoices.length>0&&<Card><Label>У контакта несколько номеров. Выберите нужный:</Label>{phoneChoices.map(phone=><Button key={phone} secondary title={phone} onPress={()=>{change('phone',phone);setPhoneChoices([]);}}/>)}</Card>}{input('note','Заметка')}</>}
 {(form==='expense'||form==='expenseEdit')&&<>{input('amount','Сумма, сом',true)}<ExpenseCategoryField categories={expenseCategoryNames(store)} value={v('category')} historicalCategory={form==='expenseEdit'?expenseOriginal.current?.category:undefined} canManage={access==='admin'} disabled={busy||pendingCount>0||connection().offline} onChange={value=>change('category',value)} onSave={categories=>commit({type:'expenseCategories',categories,expected:store.expenseCategories??null},false,randomUUID())}/>{input('note','Комментарий')}<DateTimeField label="Дата расхода" date={v('date')} time="12:00" showTime={false} onChange={date=>change('date',date)}/><Label>Расход вычитается из прибыли за выбранную дату.</Label>{form==='expenseEdit'&&!!expenseOriginal.current?.expenseHistory?.length&&<Card><Title>История изменений расхода</Title>{expenseOriginal.current.expenseHistory.slice().reverse().map((h,i)=><Row key={i} title={h.note} sub={day(new Date(h.at))+' · изменено '+day(new Date(h.changedAt))} value={format(h.amount)}/>)}</Card>}</>}
 {(form==='debt'||form==='debtEdit')&&<>{form==='debt'&&<View style={styles.actions}><Button title="Нам должны" secondary={v('side')!=='receivable'} onPress={()=>change('side','receivable')}/><Button title="Мы должны" secondary={v('side')!=='payable'} onPress={()=>change('side','payable')}/></View>}{contacts(true)}{input('customerName','Имя человека (необязательно)')}{form==='debtEdit'&&debtOriginal.current?.source!=='Начальный долг'?<Label>Сумма долга по документу: {format(debtOriginal.current?.total||0)}. Состав и сумму продажи меняйте через документ.</Label>:input('amount',form==='debtEdit'?'Сумма начисления, сом':'Начальный долг, сом',true)}<DateTimeField label="Срок оплаты и время напоминания" date={v('due')} time={v('dueTime')} onChange={(date,time)=>setValues(s=>({...s,due:date,dueTime:time}))}/><Label>Начальный долг не создаёт выручку или денежное движение. Можно выбрать контакт из базы либо записать долг только по имени.</Label></>}
 {form==='purchase'&&access==='admin'&&<><Title>{store.products.find(p=>p.id===v('productId'))?.name}</Title>{input('qty','Добавить количество, '+(store.products.find(p=>p.id===v('productId'))?.unit||'шт.'),true)}{input('cost','Закупочная цена за единицу, сом',true)}<Label>Остаток и средняя закупочная цена обновятся после сохранения.</Label></>}
 {form==='branchDebtOpening'&&<Card><Row title={peerBranchName} sub="Подтверждённый остаток" value={peerDebt?format(peerDebt.remaining):undefined}/>
  {input('amount','Добавить к долгу, сом',true)}
  <Field label="Комментарий" value={v('note')} maxLength={200} onChange={note=>change('note',note)}/>
 </Card>}
 {form==='accountPayment'&&<><Card><Title>{paymentAccount?.name||'Долг'}</Title><Row title="Общий остаток" value={format(paymentAccount?.remaining||0)}/></Card>{input('amount','Сумма оплаты, сом',true)}<Field label="Комментарий" value={v('note')} maxLength={200} onChange={note=>change('note',note)}/>{paymentMethodChoices()}{isBranchPaymentForm
 ?<Label>Остаток изменится после подтверждения заявки во втором филиале.</Label>
 :advanceAmount>0?<Row title="В аванс клиенту" value={format(advanceAmount)}/>:<Label>Сначала погашаются самые старые долги.</Label>}</>}
 {(form==='payment'||form==='paymentEdit')&&<><Card><Title>{store.debts.find(d=>d.id===v('debtId'))?.customerName||contactName(store.debts.find(d=>d.id===v('debtId'))?.contactId||'')}</Title><Label>{store.debts.find(d=>d.id===v('debtId'))?.source} · остаток {format((store.debts.find(d=>d.id===v('debtId'))?.total||0)-(store.debts.find(d=>d.id===v('debtId'))?.paid||0))}</Label></Card>{input('amount','Подтверждённая оплата, сом',true)}{paymentMethodChoices()}<Label>Сохраняйте только фактически полученный или отправленный платёж.</Label></>}
 {form==='checkout'&&<View style={{flexDirection:desktop?'row':'column',gap:16,alignItems:'flex-start'}}><View style={{flex:desktop?3:undefined,width:desktop?undefined:'100%',minWidth:0,gap:12}}><View style={styles.hero}><Text style={{color:C.muted}}>ИТОГО К ОПЛАТЕ</Text><Text style={styles.heroAmount}>{format(checkoutTotal)}</Text></View><Row title="Сумма товаров" value={format(cartSubtotal)}/><Card><Title>Состав заказа</Title>{salePriceSelector}{cartRows.map(({product:p,qty,priceInput,priceError,discount,discountError})=><View key={p.id} style={{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line}}><View style={{flex:1,gap:2}}><Text style={styles.bold}>{p.name}</Text><Label>{qty} {p.unit||'шт.'} × {format(p.price)}</Label></View><View style={{flex:1,gap:4,minWidth:110}}><Text style={styles.bold}>{format(p.price*qty-discount)}</Text><Field label={'Цена продажи, сом · '+p.name} value={priceInput} onChange={raw=>changeSalePrice(p.id,raw)} numeric/>{!!priceError&&<Text style={styles.error}>{priceError}</Text>}{!!discountError&&<Text style={styles.error}>{discountError}</Text>}</View></View>)}</Card></View><View style={{flex:desktop?2:undefined,width:desktop?undefined:'100%',minWidth:0,gap:12}}><Card><View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12}}><View style={{flex:1}}><Title>Документ A4</Title><Label>{v('documentEnabled')!=='false'?'Включён':'Выключен'}</Label></View><Switch accessibilityLabel="Документ A4" disabled={busy} value={v('documentEnabled')!=='false'} onValueChange={enabled=>change('documentEnabled',String(enabled))} trackColor={{false:C.line,true:C.green}}/></View><Label>{v('documentEnabled')!=='false'?'После оплаты откроется документ A4.':'Продажа сохранится в учёте без документа A4.'}</Label></Card>{paymentMethodChoices()}<View style={styles.actions}><Button secondary title="Оплачено полностью" onPress={()=>change('paid',String(checkoutTotal/100))}/><Button secondary title="В долг" onPress={()=>change('paid','0')}/></View>{input('paid','Получено, сом',true)}<SaleContactField contacts={store.contacts} name={v('customerName')} contactId={v('contactId')} onChange={(customerName,contactId)=>{setValues(current=>({...current,customerName,contactId}));setSaleContactId(contactId);}}/>{paidNow<checkoutTotal&&<DateTimeField label="Срок долга и время напоминания" date={v('due')} time={v('dueTime')} onChange={(date,time)=>setValues(s=>({...s,due:date,dueTime:time}))}/>}<Label>Проверка остатка выполняется ещё раз при сохранении. Продажа сверх склада не пройдёт.</Label></View></View>}
  </ScrollView>{slowWriteStatus}<View style={[styles.formFooter,desktop&&form==='checkout'&&{flexDirection:'row',alignItems:'center',justifyContent:'flex-end',flexWrap:'wrap'}]}>{((form==='checkout'&&!editingSale)||form==='payment')&&<View style={{gap:8,flexDirection:desktop&&form==='checkout'?'row':'column',flexWrap:'wrap'}}>{draftId?<Button secondary disabled={busy||pickingPhone} title="Сохранить изменения черновика" onPress={()=>void saveDraft(store.drafts?.find(d=>d.id===draftId)?.kind||'payment')}/>:<><Button secondary disabled={busy||pickingPhone} title="Черновик оплаты" onPress={()=>void saveDraft('payment')}/>{form==='checkout'&&<Button secondary disabled={busy||pickingPhone} title="Черновик чека A4" onPress={()=>void saveDraft('receipt')}/>}</>}</View>}{pendingCount>0?<Label>{pending.map(item=>describePendingOperation(item.body,store,format).title).join(' · ')} · ожидает подтверждения</Label>:saleCustomerMissing&&!error&&<Label>Выберите контакт или введите имя покупателя.</Label>}{!!error&&<Text accessibilityRole="alert" style={styles.error}>{error}</Text>}<Button title={busy?'Подождите…':pendingCount?'Проверить сохранение':form==='receiptProduct'?'Добавить в накладную ('+receiptFields.length+')':form==='product'&&duplicateProducts.length?'Добавить отдельный товар':form==='product'?'Создать товар':form==='productEdit'?'Сохранить изменения':form==='checkout'?(editingSale?'Сохранить продажу':paidNow<checkoutTotal?'Оформить продажу с долгом':'Принять оплату'):form==='expense'?'Записать расход':form==='branchDebtOpening'?'Отправить на подтверждение':isBranchPaymentForm?'Отправить заявку':(form==='payment'||form==='accountPayment')?'Подтвердить оплату':'Сохранить'} disabled={busy||pickingPhone||(pendingCount?!pendingForCurrentBranch:saleCustomerMissing||(form==='checkout'&&(checkoutTotal<=0||cartRows.some(row=>!!row.priceError||!!row.discountError))))} onPress={pendingCount?()=>void recoverPending():submit}/></View></KeyboardAvoidingView></SafeAreaView></View></Modal>
  <Modal visible={scan} onRequestClose={()=>setScan(false)} transparent={desktop} animationType={Platform.OS==='web'?"none":"slide"}><View style={desktop?styles.modalScrim:{flex:1}}><SafeAreaView style={[styles.root,desktop&&{width:'100%',maxWidth:740,alignSelf:'center',maxHeight:'96%',borderRadius:16,overflow:'hidden'}]}><View style={styles.header}><Title>QR / штрихкод</Title><Button secondary title="Закрыть" onPress={()=>setScan(false)}/></View><ScrollView contentContainerStyle={styles.content}>{scan&&permission?.granted?<><ScannerCamera torch={torch} onScan={scanned}/><Button secondary title={torch?'Выключить фонарь':'Включить фонарь'} onPress={()=>setTorch(!torch)}/></>:<Card><Label>Разрешите камеру или введите код вручную.</Label><Button title="Разрешить камеру" onPress={()=>void requestPermission().catch(fail)}/>{permission&&!permission.canAskAgain&&<Button secondary title="Открыть настройки" onPress={()=>void Linking.openSettings().catch(fail)}/>}</Card>}<Field label="Ручной ввод QR / штрихкода" value={manual} onChange={setManual}/><Button disabled={!manual.trim()} title={scanTarget.current==='product'?'Использовать код':'Найти товар'} onPress={()=>scanned(manual)}/><Button secondary title={scanTarget.current==='product'?'Вернуться к товару':isReturn?'Вернуться к возврату':'Добавить без кода'} onPress={()=>{setScan(false);if(scanTarget.current==='catalog'&&!isReturn)open('product');}}/><Label>{scanTarget.current==='product'?'Код подставится в форму. При совпадении покажем существующие товары.':isReturn?'При совпадении кода выберите товар для возврата.':'При совпадении кода можно выбрать товар или добавить отдельный.'}</Label></ScrollView></SafeAreaView></View></Modal>
  <Modal visible={!!scanChoice} onRequestClose={()=>setScanChoice('')} transparent={desktop} animationType={desktop?"fade":"slide"}><View style={desktop?styles.modalScrim:{flex:1}}><SafeAreaView style={[styles.root,desktop&&{width:'100%',maxWidth:740,alignSelf:'center',maxHeight:'96%',borderRadius:16,overflow:'hidden'}]}><View style={styles.header}><Title>{isCounter?(isReturn?'Выберите товар для возврата':'Выберите товар для продажи'):'Товары с этим кодом'}</Title><Button secondary title="Закрыть" onPress={()=>setScanChoice('')}/></View><ScrollView contentContainerStyle={styles.content}><Label>Код: {scanChoice}</Label>{scanMatches.map(p=><Card key={p.id}><Row title={p.name} sub={`${p.category}${showStock?` · остаток ${p.stock} ${p.unit||'шт.'}`:''}`} value={format(p.price)}/>{access==='admin'&&<Label>Закупочная: {format(p.cost)}</Label>}<Button disabled={page==='Продажи'&&(productById.get(p.id)?.stock||0)<=(cart[p.id]||0)} title={isCounter?'Добавить в корзину':'Показать в каталоге'} onPress={()=>chooseScannedProduct(p)}/></Card>)}{!isCounter&&<Button secondary title="Добавить новый товар с этим кодом" onPress={()=>{const code=scanChoice;setScanChoice('');open('product',{code,name:''});}}/>}</ScrollView></SafeAreaView></View></Modal>
 </WorkspaceShell></SafeAreaView></CurrencyDisplayContext.Provider>;
}

function ReceiptView({receipt,busy,onPrint,onThermal,onShare,onEdit}:{receipt:Receipt;busy:boolean;onPrint:()=>void;onThermal:(width:58|80)=>void;onShare:()=>void;onEdit?:()=>void}){
 const {format}=documentMoney(receipt.documentCurrency);
 const {C,styles}=useTheme(),display=saleReceiptDisplay(receipt);
 return <Card><View style={{gap:4}}><Label>{saleDocumentTitle(receipt.number)} A4</Label><Title>№ {receipt.number}</Title><Label>Администратор: {receiptAdministrator}</Label><Label>Покупатель: {receipt.customerName||'не указан'}</Label></View>
 <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{flexGrow:1}}><View style={styles.receiptTable}><View style={[styles.receiptRow,styles.receiptHead]}><Text style={[styles.receiptCell,styles.receiptNum]}>№</Text><Text style={[styles.receiptCell,styles.receiptName]}>Название</Text><Text style={styles.receiptCell}>Количество</Text><Text style={styles.receiptCell}>Ед. измерение</Text><Text style={[styles.receiptCell,styles.receiptMoney]}>Цена</Text><Text style={[styles.receiptCell,styles.receiptMoney]}>Сумма</Text></View>{display.lines.map((l,i)=><View key={l.productId+'-'+i} style={[styles.receiptRow,i%2===1&&styles.receiptAlternate]}><Text style={[styles.receiptCell,styles.receiptNum]}>{i+1}</Text><Text style={[styles.receiptCell,styles.receiptName]}>{l.name}</Text><Text style={styles.receiptCell}>{l.qty}</Text><Text style={styles.receiptCell}>{l.unit||'шт.'}</Text><Text style={[styles.receiptCell,styles.receiptMoney]}>{format(l.price)}</Text><Text style={[styles.receiptCell,styles.receiptMoney]}>{format(l.qty*l.price)}</Text></View>)}</View></ScrollView>
 <View style={styles.receiptTotals}><Row title="Итого" value={format(receipt.total)}/><Row title="Получено" value={format(receipt.paid)}/></View>
 {busy&&<View style={{flexDirection:'row',alignItems:'center',gap:10}}><ActivityIndicator color={C.green}/><Label>Подготавливаем документ и открываем системное окно. Не нажимайте повторно.</Label></View>}<View style={styles.actions}><Button disabled={busy} icon="chart" title={busy?'Подождите…':'Поделиться A4'} onPress={onShare}/><Button disabled={busy} secondary title="Печать A4" onPress={onPrint}/><Button disabled={busy} secondary title="Чек Xprinter 58 мм" onPress={()=>onThermal(58)}/><Button disabled={busy} secondary title="Чек Xprinter 80 мм" onPress={()=>onThermal(80)}/></View>{onEdit&&<Button disabled={busy} secondary title="Изменить состав" onPress={onEdit}/>}<Label>Для чека выберите ширину ленты и принтер в окне печати.</Label><Label>Спасибо за покупку!</Label></Card>;
}


function DocumentPagination({page,pages,total,onChange}:{page:number;pages:number;total:number;onChange:(page:number)=>void}){
 const {C,styles}=useTheme();
 const visible:number[]=[];
 for(let number=1;number<=pages;number++)if(pages<=7||number===1||number===pages||Math.abs(number-page)<=2)visible.push(number);
 const items:(number|string)[]=[];
 visible.forEach((number,index)=>{if(index&&number-visible[index-1]>1)items.push(`ellipsis-${number}`);items.push(number);});
 return <View style={styles.pagination}><Label>Страница {page} из {pages} · документов: {total}</Label><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.paginationRow}>
  <Pressable accessibilityRole="button" accessibilityLabel="Предыдущая страница" disabled={page<=1} onPress={()=>onChange(page-1)} style={[styles.pageButton,page<=1&&styles.pageButtonDisabled]}><Text style={styles.pageButtonText}>‹</Text></Pressable>
  {items.map(item=>typeof item==='number'?<Pressable accessibilityRole="button" accessibilityLabel={`Страница ${item}`} accessibilityState={{selected:item===page}} key={item} onPress={()=>onChange(item)} style={[styles.pageButton,item===page&&styles.pageButtonActive]}><Text style={[styles.pageButtonText,item===page&&styles.pageButtonTextActive]}>{item}</Text></Pressable>:<View key={item} style={styles.pageEllipsis}><Text style={styles.pageButtonText}>…</Text></View>)}
  <Pressable accessibilityRole="button" accessibilityLabel="Следующая страница" disabled={page>=pages} onPress={()=>onChange(page+1)} style={[styles.pageButton,page>=pages&&styles.pageButtonDisabled]}><Text style={styles.pageButtonText}>›</Text></Pressable>
 </ScrollView></View>;
}
