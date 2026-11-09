import {createContext,useContext} from 'react';
import {validDollarRate,type Currency} from './currency';
import {format} from './domain';

export function currencyDisplay(preference:Currency,rate?:number){
 if(preference==='USD'&&rate!==undefined&&validDollarRate(rate)){
  return {
   currency:'USD' as const,unit:'USD',
   amount:(somMinor:number)=>somMinor/rate,
   format:(somMinor:number)=>(somMinor/rate).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' $',
  };
 }
 return {currency:'KGS' as const,unit:'сом',amount:(somMinor:number)=>somMinor/100,format};
}

export const CurrencyDisplayContext=createContext(currencyDisplay('KGS'));
export const useCurrencyDisplay=()=>useContext(CurrencyDisplayContext);
