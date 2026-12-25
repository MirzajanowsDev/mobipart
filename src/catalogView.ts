import type {Product,Store} from './domain';
export type ProductOrder='alphabetical'|'newest'|'oldest';
export type ProductGridColumns=4|5|6|7|8;
export const productCategories=['Кабель','Зарядка','Наушник','Стекло','Чехол','Блютуз','Головка'] as const;
export type ProductCategory=typeof productCategories[number];
export type CatalogCategory={id:string;name:string;words:string[]};
export const defaultCatalogCategories:CatalogCategory[]=productCategories.map(name=>({id:name,name,words:({Кабель:['кабел','cable','шнур'],Зарядка:['заряд','charger'],Наушник:['науш','earphone','headphone','earbud','airpods','air pods'],Стекло:['стекл','glass'],Чехол:['чехол','чехл','case'],Блютуз:['блютуз','блютус','bluetooth','bt'],Головка:['голов','адаптер','adapter','adaptor']}[name])}));
export function readCatalogCategories(value:unknown):CatalogCategory[]{
 if(!Array.isArray(value))throw Error('Некорректные категории');
 const ids=new Set<string>(),names=new Set<string>();
 return value.map(c=>{
  if(!c||typeof c.id!=='string'||!c.id||typeof c.name!=='string'||!c.name.trim()||!Array.isArray(c.words)||c.words.some((w:unknown)=>typeof w!=='string')||ids.has(c.id)||names.has(c.name.trim().toLowerCase()))throw Error('Некорректные категории');
  ids.add(c.id);names.add(c.name.trim().toLowerCase());
  return {id:c.id,name:c.name.trim(),words:c.words.map((w:string)=>w.trim()).filter(Boolean)};
 });
}
export function matchesCatalogCategory(name:string,category?:CatalogCategory):boolean{
 if(!category)return true;
 const text=name.toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim();
 return (category.words.length?category.words:[category.name]).some(word=>{
  const term=word.toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim();
  return term==='bt'?/\bbt\b/i.test(text):!!term&&text.includes(term);
 });
}
const normalizeCategoryName=(name:string)=>name.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ').trim();

/** Explicitly assigned categories take priority; older uncategorized products keep name matching. */
export function matchesCatalogProduct(product:Pick<Product,'name'|'category'>,category:CatalogCategory|undefined,categories:CatalogCategory[]):boolean{
 if(!category)return true;
 const assigned=normalizeCategoryName(product.category||'');
 if(assigned&&assigned===normalizeCategoryName(category.name))return true;
 if(category.id.startsWith('pdf-brand-'))return matchesCatalogCategory(product.name,category);
 if(assigned&&assigned!==normalizeCategoryName('Прочее')&&categories.some(c=>normalizeCategoryName(c.name)===assigned))return false;
 return matchesCatalogCategory(product.name,category);
}
export type CatalogCategoryGroup={id:string;name:string;entries:{category:CatalogCategory;label:string}[]};
const catalogGroupRules=[
 ['screens','Экраны',/экран[а-я]*|диспле[а-я]*|displays?|screens?/iu],
 ['touch','Сенсоры',/сенсор[а-я]*|тачскрин[а-я]*|touchscreens?/iu],
 ['covers','Задние крышки',/задн[а-я]*\s+крыш[а-я]*|back\s+covers?/iu],
 ['housings','Корпуса',/(?:задн[а-я]*\s+)?корпус[а-я]*|housings?/iu],
 ['boards','Нижние платы',/нижн[а-я]*\s+плат[а-я]*|sub\s*boards?/iu],
 ['batteries','Аккумуляторы',/аккумулятор[а-я]*|батар[а-я]*|batter(?:y|ies)/iu],
 ['films','Плёнки',/(?:поляризационн[а-я]*\s+)?пл[её]нк[а-я]*|films?/iu],
 ['glass','Стёкла',/ст[её]кл[а-я]*|glass/iu],
 ['tools','Инструменты',/инст(?:р)?умент[а-я]*|tools?/iu],
 ['cables','Кабели',/кабел[а-я]*|cables?/iu],
 ['charging','Зарядки',/заряд[а-я]*|chargers?/iu],
 ['cases','Чехлы',/чех[о]?л[а-я]*|cases?/iu],
 ['headphones','Наушники',/науш[а-я]*|headphones?/iu],
 ['bluetooth','Блютуз',/блют[уо][зс][а-я]*|bluetooth/iu],
 ['adapters','Адаптеры',/головк[а-я]*|адаптер[а-я]*|adapt[eo]rs?/iu],
] as const;
const categoryLabelOrder=new Intl.Collator('ru',{numeric:true,sensitivity:'base'});

export function groupCatalogCategories(categories:readonly CatalogCategory[]):CatalogCategoryGroup[]{
 const groups=new Map<string,CatalogCategoryGroup>();
 for(const category of categories){
  const rule=catalogGroupRules.find(([, , pattern])=>pattern.test(category.name));
  const [id,name]=rule??['other','Другие категории'];
  let group=groups.get(id);
  if(!group){group={id:'catalog-group:'+id,name,entries:[]};groups.set(id,group);}
  const original=category.name.trim().replace(/\s+/g,' ');
  const short=rule?original.replace(rule[2],'').replace(/^[\s+–—-]+|[\s+–—-]+$/gu,'').replace(/\s+/g,' '):original;
  const label=(short||original).replace(/\bIPHONE\b/giu,'iPhone').replace(/\bSAMSUNG\b/giu,'Samsung').replace(/\bREDMI\b/giu,'Redmi');
  group.entries.push({category,label});
 }
 return [...catalogGroupRules.map(([id])=>groups.get(id)),groups.get('other')].filter((group):group is CatalogCategoryGroup=>!!group).map(group=>{
  const duplicateLabels=new Set<string>();
  const seen=new Set<string>();
  for(const {label} of group.entries){const key=label.toLocaleLowerCase('ru');if(seen.has(key))duplicateLabels.add(key);seen.add(key);}
  const entries=group.entries.map(entry=>duplicateLabels.has(entry.label.toLocaleLowerCase('ru'))?{...entry,label:entry.category.name}:entry);
  return {...group,entries:entries.sort((a,b)=>categoryLabelOrder.compare(a.label,b.label))};
 });
}

export function catalogCategoryLabel(groups:CatalogCategoryGroup[],selected:string){
 for(const group of groups){
  if(group.id===selected)return group.name;
  const entry=group.entries.find(({category})=>category.id===selected);
  if(entry)return group.entries.length>1&&entry.label!==entry.category.name&&group.id!=='catalog-group:other'?group.name+' · '+entry.label:entry.category.name;
 }
}

export function catalogCategoryFilter(groups:CatalogCategoryGroup[],selected:string,categories:CatalogCategory[]){
 const group=groups.find(item=>item.id===selected);
 if(!group){
  const category=groups.flatMap(item=>item.entries).find(entry=>entry.category.id===selected)?.category;
  return (product:Pick<Product,'name'|'category'>)=>matchesCatalogProduct(product,category,categories);
 }
 const names=new Set(group.entries.map(({category})=>normalizeCategoryName(category.name)));
 const assignedNames=new Set(categories.map(category=>normalizeCategoryName(category.name)));
 return (product:Pick<Product,'name'|'category'>)=>{
  const assigned=normalizeCategoryName(product.category||'');
  if(names.has(assigned))return true;
  return group.entries.some(({category})=>
   (category.id.startsWith('pdf-brand-')||!assignedNames.has(assigned)||assigned==='прочее')&&matchesCatalogCategory(product.name,category));
 };
}

const categoryNames:Record<ProductCategory,RegExp>={
 'Кабель':/кабел|cable|шнур/iu,
 'Зарядка':/заряд|charger/iu,
 'Наушник':/науш|earphones?|headphones?|earbuds?|air\s*pods?/iu,
 'Стекло':/стекл|glass/iu,
 'Чехол':/чехол|чехл|case/iu,
 'Блютуз':/блют[уо][зс]|bluetooth|\bbt\b/iu,
 'Головка':/голов|адаптер|adapter|adaptor/iu,
};
export function matchesProductCategory(name:string,category:ProductCategory|''):boolean{
 return !category||categoryNames[category].test(name);
}
// The server appends new products and updates existing products in place.
// Keeping this insertion order also covers older products without timestamps.
const productNameOrder=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
export function orderProducts(products:Product[],order:ProductOrder):Product[]{
 if(order==='alphabetical')return products.slice().sort((a,b)=>productNameOrder.compare(a.name.trim(),b.name.trim()));
 return order==='newest'?products.slice().reverse():products.slice();
}
/** Older product records use one field for both kinds of code. */
export function productSearchRank(product:Pick<Product,'article'|'name'|'code'|'category'>,query:string):number{
 const term=query.trim().toLowerCase();
 if(!term)return 0;
 const code=product.code.trim().toLowerCase();
 const barcode=/^\d+$/.test(code);
 const fields=[product.article||'',product.name,barcode?'':code,barcode?code:'',product.category];
 for(const [index,field] of fields.entries()){
  const value=field.trim().toLowerCase();
  if(value.includes(term))return index*3+(value===term?0:value.startsWith(term)?1:2);
 }
 return Infinity;
}

export function productColumns(width:number,layout:'list'|'grid',preferredColumns?:ProductGridColumns):number{
 return layout==='list'?1:preferredColumns??Math.max(1,Math.min(4,Math.floor((width-36+12)/252)));
}

/** Shared dimensions for the desktop counter header and its product rows. */
export function counterColumns(catalogWidth:number){
 const spacious=catalogWidth>=1152;
 return {spacious,gap:spacious?12:6,photo:spacious?100:44,article:spacious?150:75,code:spacious?120:64,price:spacious?115:75,stock:spacious?110:55,action:spacious?118:74};
}

export type PendingProductArchive={archived:boolean;at:string};

export function withPendingProductArchives(store:Store|null,changes:ReadonlyMap<string,PendingProductArchive>):Store|null{
 if(!store||!changes.size)return store;
 const products=store.products.map(product=>{
  const change=changes.get(product.id);
  if(!change)return product;
  if(change.archived)return {...product,archived:true,archivedAt:change.at};
  const restored={...product,archived:false};
  delete restored.archivedAt;
  return restored;
 });
 return {...store,products};
}