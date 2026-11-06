export type Product = { id: string; name: string; code: string; article?: string; category: string; price: number; cost: number; stock: number; minimum: number; unit?: string; photoUri?: string; archived?:boolean; archivedAt?:string; receivedCost?:number };
export type Contact = { id: string; name: string; phone: string; note: string; whatsappConsent?:boolean; consentAt?:string; archived?:boolean; archivedAt?:string };
export type Debt = { id: string; contactId: string; side: 'receivable' | 'payable'; total: number; paid: number; due: string; dueTime?:string; paused: boolean; source: string; customerName?: string };
export type DocumentLine = {productId:string; name:string; qty:number; price:number; cost:number; unit?:string;discount?:number;discountPercent?:number};
export type Movement = { id: string; at: string; title: string; kind: 'sale'|'purchase'|'expense'|'payment'|'opening'|'return'; saleId?:string; returnRevision?:number; debtReduction?:number; cash: number; revenue: number; cogs: number; expense: number; category: string; discount?:number; discountPercent?:number; paymentMethod?:'cash'|'transfer'; debtId?: string; contactId?:string; side?:Debt['side']; amount?:number; lines?:DocumentLine[]; customerName?:string; documentNumber?:string; documentEnabled?:boolean; sellerEmail?:string; sellerLogin?:string; voided?:boolean; voidedAt?:string; expenseHistory?:{changedAt:string;at:string;amount:number;category:string;note:string}[] };
export function movementDisplayTitle(movement:Pick<Movement,'title'|'documentNumber'>):string{
 if(!movement.documentNumber)return movement.title;
 return movement.title.toLocaleLowerCase().includes(movement.documentNumber.trim().toLocaleLowerCase())?movement.title:`${movement.documentNumber} · ${movement.title}`;
}
export type ActivityChange={before?:unknown;after?:unknown};
export type Activity={id:number;at:string;actorId:string|null;actorLabel:string;entityType:'product'|'debt'|'document';entityId:string;entityName:string;action:string;changes:Record<string,ActivityChange>};
export type Draft = {id:string;kind:'payment'|'receipt';at:string;expiresAt:string;authorLogin:string;values:Record<string,string>;cart:Record<string,number>};
export const defaultReceiptPhone='0773021111, 0553024111';
export type ReceiptDetails={address:string;instagram:string;phone?:string};
export type Store = { version: 1; name: string; products: Product[]; contacts: Contact[]; debts: Debt[]; movements: Movement[]; processed: string[]; activity?:Activity[];drafts?:Draft[];receiptDetails?:ReceiptDetails };
export type Command =
 | {type:'storeName';name:string;expected:string}
 | {type:'receiptDetails';address:string;instagram:string;phone?:string;expected:ReceiptDetails}
 | {type:'draftSave';draftId?:string;expectedDraft?:Draft;kind:Draft['kind'];values:Record<string,string>;cart:Record<string,number>}
 | {type:'draftDelete';draftId:string}
 | { type: 'product'; product: Product }
 | { type: 'contactConsent'; contactId:string; consent:boolean }
 | { type: 'productUpdate'; product: Product; expectedProduct?:Product }
 | { type: 'productPhoto'; productId: string; photoUri?: string }
 | { type: 'contact'; contact: Contact }
 | { type: 'contactUpdate'; contact:Pick<Contact,'id'|'name'|'phone'|'note'>; expectedContact:Contact }
 | { type: 'contactDelete'; contactId:string; expectedContact:Contact }
 | { type: 'sale'; draftId?:string; expectedTotal?:number; lines: { productId: string; qty: number;discountPercent?:number }[]; paid: number; discount?:number; discountPercent?:number; paymentMethod?:'cash'|'transfer'; contactId: string; due: string; dueTime?:string; customerName?:string; documentEnabled?:boolean; sellerEmail?:string; sellerLogin?:string }
 | { type: 'saleReturn'; saleId:string; expectedMovement:Movement; expectedDebt?:Debt; lines:{productId:string;qty:number}[]; paymentMethod:'cash'|'transfer' }
 | { type: 'saleVoid'; saleId:string }
 | { type: 'saleUpdate'; saleId:string; expectedMovement:Movement; sale:Extract<Command,{type:'sale'}> }
 | { type: 'debtUpdate'; debtId:string; expectedDebt:Debt; contactId:string; customerName:string; amount:number; due:string; dueTime?:string }
 | { type: 'debtVoid'; debtId:string; expectedDebt:Debt }
 | { type: 'paymentUpdate'; paymentId:string; expectedMovement:Movement; amount:number; paymentMethod:'cash'|'transfer' }
 | { type: 'paymentVoid'; paymentId:string; expectedMovement:Movement }
 | { type: 'purchase'; productId: string; qty: number; cost: number; paid: number; contactId: string; due: string }
 | { type: 'expenseUpdate'; expenseId:string; expectedMovement:Movement; amount:number; category:string; note:string; date:string }
 | { type: 'expense'; date?:string; amount: number; category: string; note: string; whatsappConsent?:boolean; consentAt?:string }
 | { type: 'debt'; contactId: string; customerName?:string; side: Debt['side']; amount: number; due: string; dueTime?:string }
 | { type: 'payment'; draftId?:string; debtId: string; amount: number; paymentMethod?:'cash'|'transfer' }
 | { type: 'pause'; debtId: string }
 | { type: 'productArchive'; productId:string; archived:boolean };
export function money(text: string): number {
 const s = text.trim().replace(',', '.');
 if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) throw Error('Введите сумму от 0 с максимум двумя знаками после запятой');
 const [a,b=''] = s.split('.'); return Number(a)*100+Number(b.padEnd(2,'0'));
}
export const format = (amount: number) => (amount/100).toLocaleString('ru-RU', {maximumFractionDigits:2})+' сом';
export function discountAmount(total:number,percent:string) {
 if(!Number.isSafeInteger(total)||total<0)throw Error('Некорректная сумма корзины');
 const rate=money(percent||'0');if(rate>10_000)throw Error('Скидка не может превышать 100%');
 return Math.round(total*rate/10_000);
}
export const lineTotal=(line:Pick<DocumentLine,'qty'|'price'|'discount'>)=>line.qty*line.price-(line.discount||0);
export function day(at = new Date()) { return new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Bishkek',year:'numeric',month:'2-digit',day:'2-digit'}).format(at); }
export function periodStart(period:'week'|'month',today=day()) {
 const [year,month,datePart]=today.split('-').map(Number);
 if(period==='month')return `${year}-${String(month).padStart(2,'0')}-01`;
 const date=new Date(Date.UTC(year,month-1,datePart-6));
 return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`;
}
function assert(ok: unknown, message: string): asserts ok { if (!ok) throw Error(message); }
function nonnegative(n: number) { assert(Number.isSafeInteger(n)&&n>=0&&n<=100_000_000_000, 'Некорректная сумма'); }
function positive(n: number) { nonnegative(n); assert(n>0,'Сумма должна быть больше нуля'); }
function quantity(n: number) { assert(Number.isSafeInteger(n)&&n>0&&n<=1_000_000,'Количество — целое число от 1 до 1 000 000'); }
function date(s: string) { assert(/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s,'Дата должна быть в формате ГГГГ-ММ-ДД'); }
export function empty(): Store { return {version:1,name:'Mobipart',products:[],contacts:[],debts:[],movements:[],processed:[]}; }
export function totals(s: Store, since = '', until = day()) {
 const m=s.movements.filter(x=>!x.voided&&day(new Date(x.at))>=since&&day(new Date(x.at))<=until);
 return { stockValue:s.products.filter(p=>!p.archived).reduce((a,p)=>a+p.stock*p.price,0), revenue:m.reduce((a,x)=>a+x.revenue,0), expense:m.reduce((a,x)=>a+x.expense,0), profit:m.reduce((a,x)=>a+x.revenue-x.cogs-x.expense,0), cash:m.reduce((a,x)=>a+x.cash,0), receivable:s.debts.filter(d=>d.side==='receivable').reduce((a,d)=>a+d.total-d.paid,0),payable:s.debts.filter(d=>d.side==='payable').reduce((a,d)=>a+d.total-d.paid,0) };
}
/** Old snapshots have no initial receipt records; reconstruct their cost from remaining inventory and sold cost. */
export function productReceivedCost(s:Store,p:Product):number{
 return p.receivedCost??(p.stock*p.cost+s.movements.filter(m=>(m.kind==='sale'||m.kind==='return')&&!m.voided).reduce((sum,m)=>sum+(m.kind==='return'?-1:1)*(m.lines||[]).filter(l=>l.productId===p.id).reduce((n,l)=>n+l.qty*l.cost,0),0));
}
export function saleReturnLines(s:Store,sale:Movement):DocumentLine[]{
 const returns=s.movements.filter(m=>m.kind==='return'&&!m.voided&&m.saleId===sale.id);
 return (sale.lines||[]).map(l=>{const returned=returns.flatMap(m=>m.lines||[]).filter(r=>r.productId===l.productId);return {...l,qty:l.qty-returned.reduce((sum,r)=>sum+r.qty,0),...(l.discount!==undefined?{discount:l.discount-returned.reduce((sum,r)=>sum+(r.discount||0),0)}:{})};}).filter(l=>l.qty>0);
}
export function saleReturnQuote(s:Store,sale:Movement,selection:{productId:string;qty:number}[]){
 assert(sale.kind==='sale'&&!sale.voided&&sale.lines?.length,'Продажа не найдена');
 const available=saleReturnLines(s,sale),quantities=new Map<string,number>();
 assert(selection.length>0,'Выберите товары для возврата');
 for(const l of selection){quantity(l.qty);quantities.set(l.productId,(quantities.get(l.productId)||0)+l.qty);}
 const lines=[...quantities].map(([productId,qty])=>{const l=available.find(l=>l.productId===productId);assert(l&&qty<=l.qty,'Количество возврата превышает проданное');return {...l,qty};});
 const prior=s.movements.filter(m=>m.kind==='return'&&!m.voided&&m.saleId===sale.id);
 const subtotal=sale.lines!.reduce((sum,l)=>sum+l.qty*l.price,0);
 const previousValue=prior.reduce((sum,m)=>sum-m.revenue,0);
 const previousSubtotal=prior.reduce((sum,m)=>sum+(m.lines||[]).reduce((n,l)=>n+l.qty*l.price,0),0);
 const selectedSubtotal=lines.reduce((sum,l)=>sum+l.qty*l.price,0);
 const selective=sale.lines!.some(l=>l.discount!==undefined);
 const amount=selective?lines.reduce((sum,line)=>{
  const original=sale.lines!.find(l=>l.productId===line.productId)!;
  const returned=prior.reduce((sum,m)=>sum+(m.lines||[]).filter(l=>l.productId===line.productId).reduce((n,l)=>n+l.qty,0),0);
  const discount=Math.round((original.discount||0)*(returned+line.qty)/original.qty)-Math.round((original.discount||0)*returned/original.qty);
  line.discount=discount;return sum+lineTotal(line);
 },0):(subtotal?Math.round(sale.revenue*(previousSubtotal+selectedSubtotal)/subtotal):0)-previousValue;
 const linked=sale.debtId?s.debts.find(d=>d.id===sale.debtId):undefined;
 assert(!sale.debtId||linked,'Долг продажи не найден');
 const outstanding=linked?linked.total-linked.paid:0;
 const debtReduction=Math.min(outstanding,amount),refund=amount-debtReduction;
 return {lines,amount,refund,debtReduction,cost:lines.reduce((sum,l)=>sum+l.qty*l.cost,0)};
}
export function storeReport(s:Store,since='',until=day()){
 const active=s.movements.filter(m=>!m.voided&&day(new Date(m.at))<=until);
 const period=active.filter(m=>day(new Date(m.at))>=since);
 const debts=new Map(s.debts.map(d=>[d.id,d]));
 const saleByDebt=new Map(active.filter(m=>m.kind==='sale').map(m=>[m.debtId||m.id+'-debt',m]));
 const received=period.filter(m=>m.kind==='sale'||m.kind==='return'||(m.kind==='payment'&&(m.side||debts.get(m.debtId||'')?.side)==='receivable'));
 const salesReceived=received.reduce((sum,m)=>sum+m.cash,0);
 const openingDebtReceived=received.filter(m=>m.kind==='payment'&&!saleByDebt.has(m.debtId||'')).reduce((sum,m)=>sum+m.cash,0);
 const eventsBySale=new Map<string,Movement[]>();
 for(const m of active){const saleId=m.kind==='return'?m.saleId:m.kind==='payment'?saleByDebt.get(m.debtId||'')?.id:undefined;if(saleId){const events=eventsBySale.get(saleId)||[];events.push(m);eventsBySale.set(saleId,events);}}
 let grossProfit=0;
 for(const sale of active.filter(m=>m.kind==='sale')){
  const events=eventsBySale.get(sale.id)||[];
  const cumulative=(before:boolean)=>{
   if(before&&day(new Date(sale.at))>=since)return 0;
   const included=events.filter(m=>!before||day(new Date(m.at))<since);
   const returns=included.filter(m=>m.kind==='return');
   const revenue=sale.revenue+returns.reduce((sum,m)=>sum+m.revenue,0),cost=sale.cogs+returns.reduce((sum,m)=>sum+m.cogs,0);
   const paid=sale.cash+included.reduce((sum,m)=>sum+m.cash,0);
   return paid-(revenue===0?cost:Math.round(cost*Math.min(paid,revenue)/revenue));
  };
  grossProfit+=cumulative(false)-cumulative(true);
 }
 const goodsReceived=s.products.reduce((sum,p)=>sum+productReceivedCost(s,p),0);
 const customerDebt=s.debts.filter(d=>d.side==='receivable').reduce((sum,d)=>sum+d.total-d.paid,0);
 const expenses=period.reduce((sum,m)=>sum+m.expense,0);
 const cashIn=period.reduce((sum,m)=>sum+Math.max(0,m.cash),0),cashOut=period.reduce((sum,m)=>sum+Math.max(0,-m.cash),0);
 const stockValue=s.products.filter(p=>!p.archived).reduce((sum,p)=>sum+p.stock*p.price,0);
 const stockCost=s.products.filter(p=>!p.archived).reduce((sum,p)=>sum+p.stock*p.cost,0);
 return {stockCost,stockValue,goodsReceived,customerDebt,arrival:goodsReceived-customerDebt,salesReceived,openingDebtReceived,grossProfit,expenses,netProfit:grossProfit-expenses,cashIn,cashOut,turnover:cashIn+cashOut,cashBalance:cashIn-cashOut};
}
export function apply(state: Store, command: Command, id: string, at: string): Store {
 assert(id.length>0,'Нет идентификатора операции');
 if (state.processed.includes(id)) return state;
 const s: Store = JSON.parse(JSON.stringify(state));
 s.drafts=(s.drafts||[]).filter(d=>Date.parse(d.expiresAt)>Date.parse(at));
 if('draftId' in command&&command.draftId&&command.type!=='draftSave'){
  const draft=s.drafts.find(d=>d.id===command.draftId);assert(draft,'Черновик удалён или срок хранения истёк');
  assert(command.type==='draftDelete'||(command.type==='payment'&&draft.kind==='payment')||command.type==='sale','Неверный тип черновика');
  s.drafts=s.drafts.filter(d=>d.id!==command.draftId);
 }
 const contact=(cid:string)=>{assert(s.contacts.some(c=>c.id===cid&&!c.archived),'Выберите клиента или поставщика');};
 const debt=(side:Debt['side'],cid:string,total:number,due:string,source:string,customerName?:string,allowUnnamed=false,dueTime?:string)=>{if(cid)contact(cid);else assert(allowUnnamed,'Выберите контакт или укажите имя');positive(total);date(due);if(dueTime)assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime),'Время должно быть в формате ЧЧ:ММ');s.debts.push({id:id+'-debt',contactId:cid,side,total,paid:0,due,dueTime,paused:false,source,customerName});};
 const record=(entry:Partial<Movement>&Pick<Movement,'title'|'kind'>)=>s.movements.push({id,at,cash:0,revenue:0,cogs:0,expense:0,category:'Прочее',...entry});
 if(['saleVoid','saleUpdate','debtVoid','debtUpdate','paymentVoid','paymentUpdate'].includes(command.type)){
  const target='saleId' in command?command.saleId:'paymentId' in command?s.movements.find(m=>m.id===command.paymentId)?.debtId:'debtId' in command?command.debtId:undefined;
  assert(!s.movements.some(m=>m.kind==='return'&&!m.voided&&(m.saleId===target||m.debtId===target)),'После возврата нельзя изменять исходную продажу или её оплаты');
 }
 switch(command.type) {
 case 'storeName': {
  const name=command.name.trim();assert(name.length>0&&name.length<=80,'Введите название магазина до 80 символов');assert(s.name===command.expected,'Название магазина изменилось. Обновите данные.');s.name=name;break;
 }
 case 'receiptDetails': {
  assert(command.address.trim().length<=200&&command.instagram.trim().length<=100&&(command.phone?.trim().length??0)<=100,'Проверьте реквизиты магазина');
  const current=s.receiptDetails||{address:'',instagram:''};
  assert(current.address===command.expected.address&&current.instagram===command.expected.instagram&&(command.phone===undefined||(current.phone??defaultReceiptPhone)===(command.expected.phone??defaultReceiptPhone)),'Реквизиты изменились. Обновите данные.');
  s.receiptDetails={address:command.address.trim(),instagram:command.instagram.trim(),...(command.phone!==undefined?{phone:command.phone.trim()}:current.phone!==undefined?{phone:current.phone}:{})};break;
 }
 case 'draftSave': {
  const original=command.draftId?s.drafts.find(d=>d.id===command.draftId):undefined;
  if(command.draftId){assert(original,'Черновик удалён или срок хранения истёк');assert(JSON.stringify(original)===JSON.stringify(command.expectedDraft),'Операция изменилась. Откройте её заново.');assert(original.kind===command.kind,'Неверный тип черновика');}
  const allowed=['paid','amount','debtId','paymentMethod','discountPercent','contactId','customerName','due','dueTime','documentEnabled'];
  assert(Object.entries(command.values).every(([key,value])=>(allowed.includes(key)||(key.startsWith('lineDiscount:')&&key.length<=141))&&typeof value==='string'&&value.length<=512),'Некорректный черновик');
  Object.values(command.cart).forEach(quantity);
  assert(s.drafts!.length<200||original,'Не больше 200 черновиков');
  s.drafts=s.drafts!.filter(d=>d.id!==original?.id);
  s.drafts.push({...original,id:original?.id||id,kind:command.kind,at:original?.at||at,expiresAt:original?.expiresAt||new Date(Date.parse(at)+30*86400000).toISOString(),authorLogin:original?.authorLogin||'Пользователь',values:command.values,cart:command.cart});break;
 }
 case 'draftDelete':break;
 case 'saleUpdate': {
  const old=s.movements.find(m=>m.id===command.saleId&&m.kind==='sale');assert(old&&!old.voided,'Документ не найден');
  assert(JSON.stringify(old)===JSON.stringify(command.expectedMovement),'Операция изменилась. Откройте её заново.');
  let working=apply(s,{type:'saleVoid',saleId:old.id},id+'-reverse',at);
  working.movements=working.movements.filter(m=>m.id!==old.id);working.processed=working.processed.filter(x=>x!==old.id);
  working=apply(working,command.sale,old.id,old.at);
  const updated=working.movements.find(m=>m.id===old.id)!;updated.documentNumber=old.documentNumber;updated.title=old.title;updated.sellerEmail=old.sellerEmail;updated.sellerLogin=old.sellerLogin;
  const updatedDebt=working.debts.find(d=>d.id===updated.debtId);if(updatedDebt)updatedDebt.source=old.documentNumber||updatedDebt.source;
  working.processed=s.processed;working.processed.push(id);return working;
 }
 case 'debtUpdate': case 'debtVoid': {
  const d=s.debts.find(d=>d.id===command.debtId);assert(d,'Долг не найден');
  assert(JSON.stringify(d)===JSON.stringify(command.expectedDebt),'Долг изменился. Откройте его заново.');
  const origin=s.movements.find(m=>m.debtId===d.id&&(m.kind==='opening'||m.kind==='sale'||m.kind==='purchase')&&!m.voided);assert(origin,'Операция долга не найдена');
  if(command.type==='debtVoid'){
   assert(origin.kind==='opening','Долг по продаже удаляется через документ');assert(d.paid===0,'Сначала отмените платежи по долгу');
   Object.assign(origin,{voided:true,voidedAt:at,contactId:d.contactId,customerName:d.customerName,side:d.side,amount:d.total});s.debts=s.debts.filter(x=>x.id!==d.id);
  }else{
   positive(command.amount);assert(command.amount>=d.paid,'Сумма долга меньше погашения');assert(origin.kind==='opening'||command.amount===d.total,'Сумма долга по продаже изменяется через документ');
   if(command.contactId)contact(command.contactId);assert(command.contactId||command.customerName.trim(),'Выберите контакт или укажите имя');date(command.due);
   if(command.dueTime)assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(command.dueTime),'Некорректное время');
   Object.assign(d,{total:command.amount,contactId:command.contactId,customerName:command.customerName.trim(),due:command.due,dueTime:command.dueTime});
   Object.assign(origin,{contactId:d.contactId,customerName:d.customerName,side:d.side,amount:d.total});
   for(const m of s.movements)if(m.debtId===d.id)Object.assign(m,{contactId:d.contactId,customerName:d.customerName,side:d.side});
  }break;
 }
 case 'paymentUpdate': case 'paymentVoid': {
  const m=s.movements.find(m=>m.id===command.paymentId&&m.kind==='payment');assert(m&&!m.voided,'Платёж не найден');
  assert(JSON.stringify(m)===JSON.stringify(command.expectedMovement),'Операция изменилась. Откройте её заново.');
  const d=s.debts.find(d=>d.id===m.debtId);assert(d,'Долг не найден');const base=d.paid-Math.abs(m.cash);assert(base>=0,'Некорректный баланс платежей');
  if(command.type==='paymentVoid'){d.paid=base;m.voided=true;m.voidedAt=at;}
  else{positive(command.amount);assert(base+command.amount<=d.total,'Оплата превышает остаток долга');assert(['cash','transfer'].includes(command.paymentMethod),'Некорректный способ оплаты');d.paid=base+command.amount;m.cash=d.side==='receivable'?command.amount:-command.amount;m.paymentMethod=command.paymentMethod;}
  break;
 }
 case 'product': {
  const p=command.product; assert(p.name.trim(),'Введите название');const code=p.code.trim();
  assert(code.length<=512,'Код слишком длинный (максимум 512 символов)');
  const article=p.article?.trim();assert(article===undefined||article.length<=100,'Артикул: не больше 100 символов');
  assert(!s.products.some(x=>x.id===p.id),'Товар уже существует');
  nonnegative(p.price);nonnegative(p.cost);assert(Number.isSafeInteger(p.stock)&&p.stock>=0&&p.stock<=1_000_000,'Количество — целое число от 0 до 1 000 000');assert(Number.isSafeInteger(p.minimum)&&p.minimum>=0&&p.minimum<=1_000_000,'Минимальный остаток — целое число от 0 до 1 000 000');
  const unit=p.unit?.trim()||'шт.';assert(unit.length<=16,'Единица измерения: не больше 16 символов');
 s.products.push({...p,name:p.name.trim(),code,...(article!==undefined?{article}:{}),unit,receivedCost:p.stock*p.cost}); break;
 }
 case 'productUpdate': {
  const p=command.product,index=s.products.findIndex(x=>x.id===p.id);assert(index>=0,'Товар не найден');assert(p.name.trim(),'Введите название');
  const code=p.code.trim();assert(code.length<=512,'Код слишком длинный (максимум 512 символов)');
  const article=p.article?.trim();assert(article===undefined||article.length<=100,'Артикул: не больше 100 символов');
  nonnegative(p.price);nonnegative(p.cost);assert(Number.isSafeInteger(p.stock)&&p.stock>=0&&p.stock<=1_000_000,'Количество — целое число от 0 до 1 000 000');
  assert(Number.isSafeInteger(p.minimum)&&p.minimum>=0&&p.minimum<=1_000_000,'Минимальный остаток — целое число от 0 до 1 000 000');
  const unit=p.unit?.trim()||'шт.';assert(unit.length<=16,'Единица измерения: не больше 16 символов');
  const prior=s.products[index],receivedCost=productReceivedCost(s,prior)+Math.max(0,p.stock-prior.stock)*p.cost;
  s.products[index]={...p,name:p.name.trim(),code,...((article??prior.article)!==undefined?{article:article??prior.article}:{}),category:p.category.trim()||'Прочее',unit,receivedCost};break;
 }
 case 'productPhoto': {
  const p=s.products.find(x=>x.id===command.productId);assert(p,'Товар не найден');
  if(command.photoUri)p.photoUri=command.photoUri;else delete p.photoUri;
  break;
 }
 case 'productArchive': {const p=s.products.find(x=>x.id===command.productId);assert(p,'Товар не найден');if(command.archived){p.archived=true;p.archivedAt=at;}else{assert(!p.archivedAt||Date.now()-Date.parse(p.archivedAt)<30*86400000,'Срок хранения в корзине истёк');p.archived=false;delete p.archivedAt;}break;}
 case 'contact': {
  const c=command.contact;assert(c.name.trim()&&c.name.trim().length<=120,'Имя: от 1 до 120 символов'); assert(/^\+[1-9]\d{7,14}$/.test(c.phone),'Телефон: +996 и номер, без пробелов');
  assert(!s.contacts.some(x=>x.id===c.id||(!x.archived&&x.phone===c.phone)),'Контакт с таким номером уже есть');s.contacts.push({id:c.id,name:c.name.trim(),phone:c.phone,note:c.note.slice(0,1000),whatsappConsent:false});break;
 }
 case 'contactUpdate': case 'contactDelete': {
  const cid=command.type==='contactUpdate'?command.contact.id:command.contactId;
  const c=s.contacts.find(x=>x.id===cid&&!x.archived);assert(c,'Контакт не найден');
  assert(JSON.stringify(c)===JSON.stringify(command.expectedContact),'Контакт изменился. Откройте его заново.');
  if(command.type==='contactDelete'){
   assert(!s.debts.some(d=>d.contactId===cid&&d.total>d.paid),'Сначала погасите все долги контакта');
   c.archived=true;c.archivedAt=at;c.whatsappConsent=false;c.consentAt=at;
  }else{
   const next=command.contact;assert(next.name.trim()&&next.name.trim().length<=120,'Имя: от 1 до 120 символов');
   assert(/^\+[1-9]\d{7,14}$/.test(next.phone),'Телефон: +996 и номер, без пробелов');
   assert(!s.contacts.some(x=>x.id!==cid&&!x.archived&&x.phone===next.phone),'Контакт с таким номером уже есть');
   if(c.phone!==next.phone){c.whatsappConsent=false;c.consentAt=at;}
   Object.assign(c,{name:next.name.trim(),phone:next.phone,note:next.note.slice(0,1000)});
  }
  break;
 }
 case 'contactConsent': {const c=s.contacts.find(x=>x.id===command.contactId&&!x.archived);assert(c,'Контакт не найден');c.whatsappConsent=command.consent;c.consentAt=at;break;}
 case 'sale': {
  assert(command.lines.length>0,'Добавьте товар в корзину');nonnegative(command.paid);
  if(command.contactId)contact(command.contactId);
  const customerName=command.customerName?.trim()||s.contacts.find(c=>c.id===command.contactId)?.name||'';assert(customerName.length<=120,'Имя покупателя: не больше 120 символов');
  const documentNumber='ПР-'+String(s.movements.filter(m=>m.kind==='sale').length+1).padStart(6,'0');
  const quantities=new Map<string,number>(),rates=new Map<string,number>(),selective=command.lines.some(l=>l.discountPercent!==undefined);
  for(const l of command.lines){quantity(l.qty);const rate=l.discountPercent||0;nonnegative(rate);assert(rate<=10000,'Скидка не может превышать 100%');assert(!rates.has(l.productId)||rates.get(l.productId)===rate,'Разные скидки одного товара');rates.set(l.productId,rate);quantities.set(l.productId,(quantities.get(l.productId)||0)+l.qty);}
  let gross=0,cost=0;const lines:DocumentLine[]=[];
  for(const [pid,qty] of quantities){const p=s.products.find(x=>x.id===pid);assert(p,'Товар не найден');assert(!p.archived,'Товар убран из каталога: '+p.name);assert(p.stock>=qty,'Недостаточно товара: '+p.name);gross+=p.price*qty;cost+=p.cost*qty;lines.push({productId:pid,name:p.name,qty,price:p.price,cost:p.cost,unit:p.unit||'шт.',...(selective?{discountPercent:rates.get(pid)||0,discount:Math.round(p.price*qty*(rates.get(pid)||0)/10000)}:{})});p.stock-=qty;}
  positive(gross);nonnegative(cost);const discount=selective?lines.reduce((sum,l)=>sum+(l.discount||0),0):command.discount??0;nonnegative(discount);assert(discount<=gross,'Скидка не может быть больше суммы товаров');if(selective){assert(!command.discountPercent,'Нельзя совмещать общую и выборочную скидку');assert(command.discount===undefined||command.discount===discount,'Сумма скидки не совпадает со строками');}else if(command.discountPercent!==undefined){nonnegative(command.discountPercent);assert(command.discountPercent<=10000,'Скидка не может превышать 100%');assert(discount===Math.round(gross*command.discountPercent/10000),'Сумма скидки не совпадает с процентом');}const total=gross-discount;positive(total);assert(command.expectedTotal===undefined||command.expectedTotal===total,'Цена товара изменилась. Обновите корзину перед оплатой.');assert(command.paid<=total,'Оплата больше суммы продажи со скидкой');
  if(command.paid<total)debt('receivable',command.contactId,total-command.paid,command.due,documentNumber,customerName,true,command.dueTime);
  record({kind:'sale',title:'Продажа · '+[...quantities.values()].reduce((a,b)=>a+b,0)+' ед.',cash:command.paid,revenue:total,cogs:cost,discount,discountPercent:command.discountPercent,paymentMethod:command.paymentMethod||'cash',category:'Продажи',lines,contactId:command.contactId,customerName,documentNumber,documentEnabled:command.documentEnabled!==false,sellerEmail:command.sellerEmail,sellerLogin:command.sellerLogin,debtId:command.paid<total?id+'-debt':undefined});break;
 }
 case 'saleReturn': {
  const sale=s.movements.find(m=>m.kind==='sale'&&m.id===command.saleId);assert(sale,'Продажа не найдена');
  assert(JSON.stringify(sale)===JSON.stringify(command.expectedMovement),'Операция изменилась. Откройте её заново.');
  assert(['cash','transfer'].includes(command.paymentMethod),'Выберите наличные или перевод');
  assert(!sale.debtId||JSON.stringify(s.debts.find(d=>d.id===sale.debtId))===JSON.stringify(command.expectedDebt),'Операция изменилась. Откройте её заново.');
  const quote=saleReturnQuote(s,sale,command.lines);
  for(const line of quote.lines){const product=s.products.find(p=>p.id===line.productId);assert(product,'Товар продажи не найден');assert(product.stock+line.qty<=1_000_000,'Нельзя вернуть товар: превышен предел остатка');product.stock+=line.qty;}
  if(sale.debtId){const d=s.debts.find(d=>d.id===sale.debtId)!;d.total-=quote.debtReduction;}
  sale.returnRevision=(sale.returnRevision||0)+1;
  record({kind:'return',title:'Возврат · '+(sale.documentNumber||sale.title),saleId:sale.id,debtId:sale.debtId,contactId:sale.contactId,customerName:sale.customerName,category:'Возвраты',paymentMethod:command.paymentMethod,lines:quote.lines,revenue:-quote.amount||0,cogs:-quote.cost||0,cash:-quote.refund||0,debtReduction:quote.debtReduction});break;
 }
 case 'saleVoid': {
  const sale=s.movements.find(x=>x.id===command.saleId&&x.kind==='sale');assert(sale,'Документ не найден');assert(!sale.voided,'Документ уже аннулирован');
  const linked=sale.debtId?s.debts.find(d=>d.id===sale.debtId):undefined;
  assert(!linked||linked.paid===0,'Документ с погашением долга нельзя удалить');
  assert(!sale.debtId||!s.movements.some(m=>m.kind==='payment'&&!m.voided&&m.debtId===sale.debtId),'Документ с платежами нельзя удалить');
  for(const line of sale.lines||[]){const product=s.products.find(x=>x.id===line.productId);assert(product,'Товар документа не найден');assert(product.stock+line.qty<=1_000_000,'Нельзя вернуть товар: превышен предел остатка');product.stock+=line.qty;}
  if(sale.debtId)s.debts=s.debts.filter(d=>d.id!==sale.debtId);
  sale.voided=true;sale.voidedAt=at;break;
 }
 case 'purchase': {
  const p=s.products.find(x=>x.id===command.productId);assert(p,'Выберите товар');quantity(command.qty);nonnegative(command.cost);nonnegative(command.paid);
  const total=command.qty*command.cost;nonnegative(total);assert(command.paid<=total,'Оплата больше стоимости закупки');
  if(command.paid<total)debt('payable',command.contactId,total-command.paid,command.due,'Закупка '+p.name);
  p.receivedCost=productReceivedCost(s,p)+total;
  p.cost=Math.round((p.stock*p.cost+total)/(p.stock+command.qty));p.stock+=command.qty;
  record({kind:'purchase',title:'Приёмка · '+p.name,cash:-command.paid,category:'Закупка',lines:[{productId:p.id,name:p.name,qty:command.qty,price:command.cost,cost:command.cost,unit:p.unit||'шт.'}]});break;
 }
 case 'expense': {
  positive(command.amount);assert(command.category.trim(),'Введите категорию');assert(command.note.trim().length<=200&&command.category.trim().length<=100,'Слишком длинный комментарий или категория');
  if(command.date)date(command.date);
  record({kind:'expense',title:command.note.trim()||command.category.trim(),cash:-command.amount,expense:command.amount,category:command.category.trim(),...(command.date?{at:command.date+'T12:00:00+06:00'}:{})});break;
 }
 case 'expenseUpdate': {
  const m=s.movements.find(m=>m.id===command.expenseId&&m.kind==='expense'&&!m.voided);assert(m,'Расход не найден');
  assert(JSON.stringify(m)===JSON.stringify(command.expectedMovement),'Операция изменилась. Откройте её заново.');
  positive(command.amount);date(command.date);assert(command.category.trim(),'Введите категорию');assert(command.note.trim().length<=200&&command.category.trim().length<=100,'Слишком длинный комментарий или категория');
  m.expenseHistory=[...(m.expenseHistory||[]),{changedAt:at,at:m.at,amount:m.expense,category:m.category,note:m.title}];
  Object.assign(m,{at:command.date+'T12:00:00+06:00',expense:command.amount,cash:-command.amount,category:command.category.trim(),title:command.note.trim()||command.category.trim()});break;
 }
 case 'debt': debt(command.side,command.contactId,command.amount,command.due,'Начальный долг',command.customerName,true,command.dueTime);record({kind:'opening',title:'Внесён начальный долг',debtId:id+'-debt',contactId:command.contactId,customerName:command.customerName,side:command.side,amount:command.amount});break;
 case 'payment': {
  const d=s.debts.find(x=>x.id===command.debtId);assert(d,'Долг не найден');positive(command.amount);assert(command.amount<=d.total-d.paid,'Переплата: укажите сумму не больше остатка');d.paid+=command.amount;
  record({kind:'payment',title:d.side==='receivable'?'Погашение долга клиента':'Оплата долга поставщику',cash:d.side==='receivable'?command.amount:-command.amount,paymentMethod:command.paymentMethod||'cash',debtId:d.id,contactId:d.contactId,customerName:d.customerName,side:d.side});break;
 }
 case 'pause': {const d=s.debts.find(x=>x.id===command.debtId);assert(d,'Долг не найден');d.paused=!d.paused;break;}
 }
 s.processed.push(id);return s;
}
export function sample(): Store {
 let s=empty(); const at=new Date().toISOString();
 s=apply(s,{type:'contact',contact:{id:'c1',name:'Азамат · пример',phone:'+996700000001',note:'Вымышленный клиент'}},'seed-c',at);
 for(const [id,name,code,price,cost,category] of [['p1','Кабель USB-C','200000000001',65000,30000,'Кабели'],['p2','Наушники Wireless','200000000002',280000,170000,'Аудио'],['p3','Зарядное устройство 20W','200000000003',150000,80000,'Зарядки']] as const){
 s=apply(s,{type:'product',product:{id,name,code,price,cost,category,stock:0,minimum:3}},'seed-'+id,at);
 s=apply(s,{type:'purchase',productId:id,qty:10,cost,paid:cost*10,contactId:'',due:day()},'stock-'+id,at);
 }
 s=apply(s,{type:'sale',lines:[{productId:'p2',qty:2},{productId:'p1',qty:3}],paid:200000,contactId:'c1',due:day()},'seed-sale',at);
 return apply(s,{type:'expense',amount:15000,category:'Доставка',note:'Доставка · пример'},'seed-expense',at);
}
