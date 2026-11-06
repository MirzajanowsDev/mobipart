import {format} from './domain.ts';
import {loginLabel} from './login.ts';

export function activityValue(key:string,value:unknown):string{
 if(value===undefined||value===null)return '—';
 if(['Цена продажи','Закупочная цена','Оптовая цена','Сумма','Оплачено'].includes(key)&&typeof value==='number')return format(value);
 if(key==='Вид долга')return value==='receivable'?'Нам должны':value==='payable'?'Мы должны':String(value);
 if(key==='Напоминание'&&typeof value==='boolean')return value?'Приостановлено':'Включено';
 if(key==='Статус'&&typeof value==='boolean')return value?'В корзине':'В каталоге';
 if(typeof value==='boolean')return value?'Да':'Нет';
 if(typeof value==='object')return JSON.stringify(value);
 return String(value);
}

export function activityActor(label?:string|null):string{
 return loginLabel(label?.trim());
}
