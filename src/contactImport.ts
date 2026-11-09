import type {Contact} from './domain';

type Fields={name:string;phone:string;note:string};
const aliases={
 name:['имя','фио','название','клиент','контакт','name','fullname','customername','имяорганизация'],
 phone:['телефон','номертелефона','номер','мобильный','phone','mobile','tel','phonenumber'],
 note:['заметка','примечание','комментарий','note','notes','comment']
};
const header=(value:string)=>value.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');

export function contactImportPhone(value:string){
 const text=value.trim().replace(/[\s().-]/g,'').replace(/^00/,'+');
 if(!/^\+?\d+$/.test(text))return '';
 if(/^0\d{9}$/.test(text))return '+996'+text.slice(1);
 if(/^\d{9}$/.test(text))return '+996'+text;
 const phone=text.startsWith('+')?text:'+'+text;
 return /^\+[1-9]\d{7,14}$/.test(phone)?phone:'';
}

function table(headers:string[],rows:string[][]):Fields[]{
 const keys=headers.map(header);
 const indexes=Object.fromEntries(Object.entries(aliases).map(([key,names])=>[key,keys.findIndex(value=>names.includes(value))]));
 if(indexes.name<0||indexes.phone<0)throw Error('В файле нужны столбцы «Имя» и «Телефон».');
 return rows.filter(row=>row.some(value=>value.trim())).map(row=>({
  name:row[indexes.name]||'',phone:row[indexes.phone]||'',note:row[indexes.note]||''
 }));
}

function readVcards(source:string):Fields[]{
 const text=source.replace(/\r\n?/g,'\n').replace(/\n[ \t]/g,'');
 const cards=[...text.matchAll(/^BEGIN:VCARD\s*\n([\s\S]*?)^END:VCARD\s*$/gim)];
 if(!cards.length)throw Error('В файле VCF не найдено контактов.');
 const decode=(value:string)=>value.replace(/\\([nN,;\\])/g,(_,c:string)=>/[nN]/.test(c)?'\n':c);
 return cards.map(([,body])=>{
  const props=body.split('\n').flatMap(line=>{
   const colon=line.indexOf(':');if(colon<0)return [];
   const key=line.slice(0,colon).split(';')[0].split('.').pop()?.toUpperCase();
   return [{key,value:line.slice(colon+1)}];
  });
  const get=(key:string)=>props.find(p=>p.key===key)?.value||'';
  const phone=props.filter(p=>p.key==='TEL').map(p=>contactImportPhone(p.value.replace(/^tel:/i,''))).find(Boolean)||'';
  return {name:decode(get('FN')||get('N').split(';').filter(Boolean).join(' ')),phone,note:decode(get('NOTE'))};
 });
}

// A SQL file is parsed as text. Only literal INSERT rows with explicit columns are accepted.
function readSql(text:string):Fields[]{
 const spacing=/(?:\s+|--[^\r\n]*|\/\*[\s\S]*?\*\/)*/y;
 const tokens=/'(?:''|[^'])*'|"(?:[^"]|"")*"|`(?:[^`]|\x60\x60)*`|[\p{L}_][\p{L}\p{N}_$]*|[-+]?\d+(?:\.\d+)?|[(),.;]/uy;
 let offset=0;
 let current='';
 const next=()=>{
  spacing.lastIndex=offset;spacing.exec(text);offset=spacing.lastIndex;
  if(offset===text.length){current='';return current;}
  tokens.lastIndex=offset;const match=tokens.exec(text);
  if(!match)throw Error('Неподдерживаемый синтаксис SQL.');
  offset=tokens.lastIndex;current=match[0];
  return current;
 };
 const expect=(token:string)=>{if(current.toUpperCase()!==token)throw Error('SQL должен содержать INSERT INTO с именами столбцов и обычными значениями.');next();};
 const identifier=()=>{const value=current;if(!/^[\p{L}_"`]/u.test(value))throw Error('В SQL ожидалось имя таблицы или столбца.');next();return value.replace(/^["`]|["`]$/g,'');};
 const list=(read:()=>string)=>{
  expect('(');const values=[read()];
  while(current===','){next();values.push(read());}
  expect(')');return values;
 };
 const value=()=>{
  const literal=current;
  if(!/^'(?:''|[^'])*'$/.test(literal)&&!/^[-+]?\d+(?:\.\d+)?$/.test(literal)&&literal.toUpperCase()!=='NULL')throw Error('В SQL поддерживаются текст, числа и NULL.');
  next();
  return literal.toUpperCase()==='NULL'?'':literal.startsWith("'")?literal.slice(1,-1).replace(/''/g,"'"):literal;
 };
 const out:Fields[]=[];
 next();
 while(current){
  expect('INSERT');expect('INTO');identifier();
  if(current==='.'){next();identifier();}
  const columns=list(identifier);
  expect('VALUES');
  const rows=[list(value)];
  while(current===','){next();rows.push(list(value));}
  if(rows.some(row=>row.length!==columns.length))throw Error('В SQL количество значений должно совпадать с количеством столбцов.');
  if(current)expect(';');
  for(const row of table(columns,rows))out.push(row);
 }
 if(!out.length)throw Error('В SQL не найдены строки контактов в формате INSERT INTO.');
 return out;
}

export async function parseContactFile(name:string,buffer:ArrayBuffer):Promise<Fields[]>{
 const ext=name.toLowerCase().split('.').pop();
 if(ext==='vcf'||ext==='vcard'||ext==='sql'){
  const text=new TextDecoder().decode(buffer).replace(/^\uFEFF/,'').trim();
  return ext==='sql'?readSql(text):readVcards(text);
 }
 if(ext!=='xlsx'&&ext!=='xls'&&ext!=='csv')throw Error('Выберите файл XLSX, XLS, CSV, VCF или SQL.');
 const {read,utils}=await import('xlsx');
 const book=ext==='csv'?read(new TextDecoder().decode(buffer),{type:'string',raw:true,sheetRows:2002}):
  read(buffer,{type:'array',raw:true,sheetRows:2002});
 const sheet=book.Sheets[book.SheetNames[0]];
 if(!sheet)throw Error('Таблица пуста.');
 const [columns,...rows]=utils.sheet_to_json<unknown[]>(sheet,{header:1,raw:true,defval:'',blankrows:false})
  .map(row=>row.map(value=>String(value??'')));
 if(!columns)throw Error('Таблица пуста.');
 return table(columns,rows);
}

export function prepareContactImport(rows:Fields[],contacts:Contact[]){
 if(rows.length>2000)throw Error('В одном файле может быть до 2 000 контактов. Разделите файл на части.');
 const phones=new Set(contacts.filter(c=>!c.archived).map(c=>contactImportPhone(c.phone)));
 const accepted:Fields[]=[];
 let duplicates=0,invalid=0;
 for(const row of rows){
  const name=row.name.trim(),phone=contactImportPhone(row.phone);
  if(!name||name.length>120||!phone){invalid++;continue;}
  if(phones.has(phone)){duplicates++;continue;}
  phones.add(phone);accepted.push({name,phone,note:row.note.trim().slice(0,1000)});
 }
 return {accepted,duplicates,invalid};
}
