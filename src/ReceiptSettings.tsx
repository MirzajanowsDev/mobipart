import React,{useState} from 'react';
import {defaultReceiptPhone,money,type ReceiptDetails} from './domain';
import {validDollarRate} from './currency';
import {Button,Card,Field,Label,Title} from './ui';
export function ReceiptSettings({details,busy,onSave}:{details:ReceiptDetails;busy:boolean;onSave:(details:ReceiptDetails,expected:ReceiptDetails)=>void}){
 const [address,setAddress]=useState(details.address),[instagram,setInstagram]=useState(details.instagram),[phone,setPhone]=useState(details.phone??defaultReceiptPhone);
 return <Card><Title>Реквизиты документов и чеков</Title><Label>Укажите телефоны, адрес и Instagram этого филиала. Пустые поля не появятся в документах.</Label><Field label="Телефоны" value={phone} onChange={setPhone} maxLength={100}/><Field label="Адрес" value={address} onChange={setAddress} maxLength={200}/><Field label="Instagram" value={instagram} onChange={setInstagram} maxLength={100}/><Button disabled={busy} title="Сохранить реквизиты" onPress={()=>onSave({address:address.trim(),instagram:instagram.trim(),phone:phone.trim()},{...details,phone:details.phone??defaultReceiptPhone})}/></Card>;
}

export function StoreNameSettings({name,busy,onSave}:{name:string;busy:boolean;onSave:(name:string,expected:string)=>void}){
 const [value,setValue]=useState(name);
 return <Card><Title>Название магазина</Title><Label>Название появится на всех устройствах и в документах.</Label><Field label="Название магазина" value={value} onChange={setValue} maxLength={80}/><Button disabled={busy||!value.trim()||value.trim()===name} title="Сохранить название" onPress={()=>onSave(value.trim(),name)}/></Card>;
}

export function DollarRateSettings({rate,busy,onSave}:{rate?:number;busy:boolean;onSave:(rate:number,expected:number|null)=>void}){
 const [value,setValue]=useState(rate===undefined?'':String(rate/100));
 let nextRate=0;
 try{nextRate=money(value);}catch{}
 return <Card><Title>Курс доллара</Title>
  <Field label="Сомов за 1 доллар США" value={value} onChange={setValue} numeric/>
  <Button disabled={busy||!validDollarRate(nextRate)||nextRate===rate} title="Сохранить курс" onPress={()=>onSave(nextRate,rate??null)}/>
 </Card>;
}
