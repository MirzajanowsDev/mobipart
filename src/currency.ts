export type Currency = 'KGS' | 'USD';
export type DocumentCurrency = {currency:'KGS'} | {currency:'USD';dollarRate:number};
export function documentCurrency(currency:Currency,rate?:number):DocumentCurrency {
 return currency==='USD'&&rate!==undefined&&validDollarRate(rate)?{currency,dollarRate:rate}:{currency:'KGS'};
}

// The rate is stored as hundredths of a som for one dollar.
export const maxDollarRate = 100_000;

export function validDollarRate(rate: number): boolean {
 return Number.isInteger(rate)&&rate>0&&rate<=maxDollarRate;
}

export function toSom(amount: number, dollarRate: number): number {
 if (!Number.isSafeInteger(amount) || Math.abs(amount)>100_000_000_000 ||
     !validDollarRate(dollarRate)) {
  throw Error('Проверьте сумму и курс доллара');
 }
 const result=Math.sign(amount)*Math.floor((Math.abs(amount)*dollarRate+50)/100);
 if (Math.abs(result)>100_000_000_000) throw Error('Сумма в сомах превышает допустимый предел');
 return result;
}

export function toDollars(amount: number, dollarRate: number): number {
 if (!Number.isSafeInteger(amount) || Math.abs(amount)>100_000_000_000 ||
     !validDollarRate(dollarRate)) throw Error('Проверьте сумму и курс доллара');
 return Math.sign(amount)*Math.floor((Math.abs(amount)*100+Math.floor(dollarRate/2))/dollarRate);
}
