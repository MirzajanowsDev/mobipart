import React,{useState} from 'react';
import {Pressable,View} from 'react-native';
import {Text} from './InterfaceTypography';
import {validateExpenseCategories} from './domain';
import {Button,Card,Field,Icon,Label,Title,useTheme} from './ui';

type Props={
 categories:string[];
 value:string;
 historicalCategory?:string;
 canManage:boolean;
 disabled:boolean;
 onChange:(value:string)=>void;
 onSave:(categories:string[])=>Promise<boolean>;
};
type Editor={kind:'add'}|{kind:'rename'|'remove';name:string};

export function ExpenseCategoryField({categories,value,historicalCategory,canManage,disabled,onChange,onSave}:Props){
 const {C,styles}=useTheme();
 const [picking,setPicking]=useState(false);
 const [managing,setManaging]=useState(false);
 const [editor,setEditor]=useState<Editor>();
 const [name,setName]=useState('');
 const [validation,setValidation]=useState('');
 const historical=historicalCategory&&!categories.includes(historicalCategory)?historicalCategory:undefined;
 const choices=historical?[...categories,historical]:categories;
 const selected=choices.includes(value)?value:'';

 function start(next:Editor){
  setEditor(next);
  setName(next.kind==='rename'?next.name:'');
  setValidation('');
 }
 async function save(){
  if(!editor||disabled)return;
  const nextName=name.trim();
  if(editor.kind!=='add'&&!categories.includes(editor.name)){
   setValidation('Категория изменилась. Выберите её заново.');
   return;
  }
  const next=editor.kind==='add'?[...categories,nextName]:
   editor.kind==='rename'?categories.map(item=>item===editor.name?nextName:item):
    categories.filter(item=>item!==editor.name);
  try{validateExpenseCategories(next);}
  catch(error){setValidation((error as Error).message);return;}
  if(!await onSave(next))return;
  if(editor.kind==='add'||editor.kind==='rename'&&value===editor.name)onChange(nextName);
  if(editor.kind==='remove'&&value===editor.name&&value!==historicalCategory)onChange('');
  setEditor(undefined);
  setValidation('');
 }

 return <View style={{gap:8}}>
  <Label>Категория расхода</Label>
  <Pressable accessibilityRole="button" accessibilityLabel={'Категория расхода: '+(selected||'Выберите категорию')}
   accessibilityState={{expanded:picking,disabled}} disabled={disabled}
   style={[styles.input,{flexDirection:'row',alignItems:'center',gap:10}]}
   onPress={()=>{setPicking(!picking);setManaging(false);setEditor(undefined);}}>
   <Text style={{flex:1,color:selected?C.ink:C.muted}}>{selected||'Выберите категорию'}</Text>
   <View style={{transform:[{rotate:picking?'-90deg':'90deg'}]}}><Icon name="chevronRight" size={16} color={C.muted}/></View>
  </Pressable>
  {picking&&<Card>
   {!choices.length&&<Label>Список категорий пуст.</Label>}
   {choices.map(item=><Pressable key={item} accessibilityRole="button" accessibilityState={{selected:item===selected}} disabled={disabled}
    style={[styles.row,item===selected&&{backgroundColor:C.mint}]} onPress={()=>{onChange(item);setPicking(false);}}>
    <Text style={[styles.bold,{flex:1}]}>{item}</Text>
    {item===historical&&<Label>Из записи</Label>}
   </Pressable>)}
  </Card>}
  {canManage&&<Button secondary disabled={disabled} title={managing?'Закрыть категории':'Управление категориями'}
   onPress={()=>{setManaging(!managing);setPicking(false);setEditor(undefined);}}/>}
  {canManage&&managing&&<Card>
   <Title>Категории расходов</Title>
   {!editor&&<Button secondary title="Добавить категорию" disabled={disabled} onPress={()=>start({kind:'add'})}/>}
   {editor&&<>
    {editor.kind==='remove'?<Label>Удалить «{editor.name}» из списка?</Label>:
     <Field label="Название категории" value={name} maxLength={100} onChange={value=>{setName(value);setValidation('');}}/>}
    {!!validation&&<Text accessibilityRole="alert" style={styles.error}>{validation}</Text>}
    <View style={styles.actions}>
     <Button title={editor.kind==='remove'?'Удалить':'Сохранить категорию'} disabled={disabled} onPress={()=>void save()}/>
     <Button secondary title="Отмена" onPress={()=>setEditor(undefined)}/>
    </View>
   </>}
   {categories.map(item=><View key={item} style={styles.row}>
    <Text style={[styles.bold,{flex:1,minWidth:0}]}>{item}</Text>
    <View style={styles.actions}>
     <Pressable accessibilityRole="button" accessibilityLabel={'Переименовать '+item} disabled={disabled}
      hitSlop={6} style={{padding:8}} onPress={()=>start({kind:'rename',name:item})}><Icon name="edit" size={18} color={C.green}/></Pressable>
     <Pressable accessibilityRole="button" accessibilityLabel={'Удалить '+item} disabled={disabled}
      hitSlop={6} style={{padding:8}} onPress={()=>start({kind:'remove',name:item})}><Icon name="trash" size={18} color={C.red}/></Pressable>
    </View>
   </View>)}
  </Card>}
 </View>;
}
