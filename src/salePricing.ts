import {money,type Product} from './domain.ts';

export type SalePriceTier='wholesale'|'dealer';

export function saleCatalogPrice(product:Pick<Product,'price'|'dealerPrice'>,tier:SalePriceTier):number|null{
 return tier==='wholesale'?product.price:product.dealerPrice&&product.dealerPrice>0?product.dealerPrice:null;
}

export function unitSalePrice(raw:string,base:number|null):number{
 if(!raw.trim()){
  if(base===null)throw Error('Укажите дилерскую цену или выберите оптовую.');
  return base;
 }
 const price=money(raw);
 if(price>100_000_000_000)throw Error('Цена превышает допустимую сумму.');
 return price;
}
