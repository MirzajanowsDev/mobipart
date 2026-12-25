import type {Command,Store} from './domain';

const titles:Record<Command['type'],string>={
 documentHide:'Удаление документа',documentRestore:'Восстановление документа',catalogCategories:'Изменение категорий',
 productImport:'Импорт товаров',contactImport:'Импорт контактов',storeName:'Название магазина',dollarRate:'Курс доллара',
 receiptDetails:'Реквизиты документов',draftSave:'Сохранение черновика',draftDelete:'Удаление черновика',
 product:'Добавление товара',productUpdate:'Изменение товара',productMedia:'Фото или штрихкод товара',
 productPhoto:'Замена фото товара',productArchive:'Перемещение товара в корзину',contact:'Добавление контакта',
 contactUpdate:'Изменение контакта',contactDelete:'Удаление контакта',contactConsent:'Согласие на WhatsApp',
 sale:'Продажа',saleUpdate:'Изменение продажи',saleReturn:'Возврат товара',saleVoid:'Аннулирование продажи',
 supplierAdd:'Добавление поставщика',supplierUpdate:'Изменение поставщика',supplierArchive:'Архивирование поставщика',
 supplierReceipt:'Приёмка товара',supplierReceiptUpdate:'Исправление накладной',branchTransferSend:'Отправка передачи',branchTransferAccept:'Приём передачи',branchTransferRestoreDetails:'Фото и цены передачи',
 debt:'Начисление долга',branchDebtOpening:'Начальный долг филиала',branchDebtOpeningAccept:'Принятие начального долга',branchDebtPaymentRequest:'Заявка на оплату филиалу',branchDebtPaymentDecision:'Решение по оплате филиала',debtUpdate:'Изменение долга',debtVoid:'Аннулирование долга',
 accountPayment:'Общая оплата долга',accountPaymentVoid:'Отмена общей оплаты',payment:'Погашение долга',paymentUpdate:'Изменение оплаты',paymentVoid:'Отмена оплаты',
 purchase:'Пополнение остатка',expense:'Расход',expenseCategories:'Изменение категорий расходов',expenseUpdate:'Изменение расхода',expenseVoid:'Удаление расхода из отчёта',
 pause:'Настройка напоминания',
};

export function describePendingOperation(body:string,store:Store|null,format:(amount:number)=>string){
 try{
  const command:Command=JSON.parse(body);
  if(!command||!Object.prototype.hasOwnProperty.call(titles,command.type))return {title:'Неизвестная операция'};
  const title=command.type==='productArchive'&&!command.archived?'Восстановление товара':titles[command.type];
  const sale=command.type==='sale'?command:command.type==='saleUpdate'?command.sale:undefined;
  if(sale)return {title,detail:[sale.customerName,sale.expectedTotal===undefined?undefined:format(sale.expectedTotal)].filter(Boolean).join(' · ')};
  if(command.type==='product'||command.type==='productUpdate')return {title,detail:command.product.name};
  if(command.type==='accountPayment')return {title,detail:format(command.amount)};
  if(command.type==='payment'||command.type==='paymentUpdate'){
   const debt=store?.debts.find(item=>item.id===(command.type==='payment'?command.debtId:command.expectedMovement.debtId));
   const name=debt?.customerName||store?.contacts.find(contact=>contact.id===debt?.contactId)?.name;
   return {title,detail:[name,format(command.amount)].filter(Boolean).join(' · ')};
  }
  if('productId' in command)return {title,detail:store?.products.find(p=>p.id===command.productId)?.name};
  if('lines' in command)return {title,detail:`Позиций: ${command.lines.length}`};
  return {title};
 }catch{return {title:'Не удалось прочитать операцию'};}
}
