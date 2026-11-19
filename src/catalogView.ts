import type {Product} from './domain';
export type ProductOrder='newest'|'oldest';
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
/** Explicitly assigned categories take priority; older uncategorized products keep name matching. */
export function matchesCatalogProduct(product:Pick<Product,'name'|'category'>,category:CatalogCategory|undefined,categories:CatalogCategory[]):boolean{
 if(!category)return true;
 const normalize=(value:string)=>value.toLocaleLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim();
 const assigned=normalize(product.category||'');
 if(assigned&&assigned===normalize(category.name))return true;
 if(category.id.startsWith('pdf-brand-'))return matchesCatalogCategory(product.name,category);
 if(assigned&&assigned!==normalize('Прочее')&&categories.some(c=>normalize(c.name)===assigned))return false;
 return matchesCatalogCategory(product.name,category);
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
export function orderProducts(products:Product[],order:ProductOrder):Product[]{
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
