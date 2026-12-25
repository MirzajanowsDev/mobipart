import React,{useEffect,useState} from 'react';
import {Modal,ScrollView,View} from 'react-native';
import {randomUUID} from 'expo-crypto';
import {ActionMenu,Button,Card,Field,Label,Row,Title,useTheme} from './ui';
import {groupCatalogCategories,readCatalogCategories,type CatalogCategory} from './catalogView';

export function CatalogCategoriesEditor({visible,categories,legacyCategories,onClose,onSave}:{visible:boolean;categories:CatalogCategory[];legacyCategories?:CatalogCategory[];onClose:()=>void;onSave:(categories:CatalogCategory[])=>Promise<void>}){
 const [expandedGroup,setExpandedGroup]=useState<string>();
 const {C,styles}=useTheme(),[draft,setDraft]=useState<CatalogCategory[]>([]),[id,setId]=useState(''),[name,setName]=useState(''),[words,setWords]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{if(visible){setExpandedGroup(undefined);setDraft(categories.map(c=>({...c,words:[...c.words]})));setId('');setName('');setWords('');setError('');}},[visible,categories]);
 function clear(){setId('');setName('');setWords('');setError('');}
 function changedDraft(){
  const title=name.trim();if(!title)throw Error('Введите название категории.');
  if(draft.some(c=>c.id!==id&&c.name.toLowerCase()===title.toLowerCase()))throw Error('Категория с таким названием уже есть.');
  const category={id:id||randomUUID(),name:title,words:[...new Set((words.trim()?words.split(','):[title]).map(w=>w.trim()).filter(Boolean))]};
  return id?draft.map(c=>c.id===id?category:c):[...draft,category];
 }
 function apply(){try{setDraft(changedDraft());clear();}catch(e){setError(e instanceof Error?e.message:'Проверьте категорию.');}}
 async function save(){if(busy)return;setBusy(true);setError('');try{await onSave(readCatalogCategories(name.trim()||id?changedDraft():draft));onClose();}catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить категории.');}finally{setBusy(false);}}
 function categoryRow(c:CatalogCategory,label:string){
 const edit=()=>{setId(c.id);setName(c.name);setWords(c.words.join(', '));setError('');};
 return <Card key={c.id}><View style={{flexDirection:'row',alignItems:'center',gap:8}}><View style={{flex:1}}><Row title={label} sub={c.words.join(', ')} onPress={busy?undefined:edit}/></View><ActionMenu compact accessibilityLabel={'Действия категории · '+c.name} items={[
  {icon:'edit',label:'Изменить',disabled:busy,onPress:edit},
  {icon:'trash',label:'Убрать',disabled:busy,destructive:true,onPress:()=>{setDraft(list=>list.filter(x=>x.id!==c.id));if(id===c.id)clear();}},
 ]}/></View></Card>;
  }
 return <Modal visible={visible} transparent animationType="fade" onRequestClose={()=>{if(!busy)onClose();}}><View style={styles.modalScrim}><View style={{width:'100%',maxWidth:720,maxHeight:'90%',backgroundColor:C.bg,borderRadius:16,overflow:'hidden'}}><View style={styles.header}><Title>Категории товаров</Title><Button secondary disabled={busy} title="Закрыть" onPress={onClose}/></View><ScrollView style={{flexShrink:1}} contentContainerStyle={styles.content}><Label>Товары попадают в выбранную категорию. Для старых товаров также используется поиск по словам в названии. Нажмите «Сохранить категории», чтобы сохранить этот список в базе текущего филиала и показать его всем пользователям этого филиала. При изменении названия оно обновится у товаров этой категории.</Label>{legacyCategories&&<Card><Label>На этом устройстве есть старый список. Загрузите его в редактор и проверьте перед сохранением в филиал.</Label><Button secondary disabled={busy} title="Загрузить старый список" onPress={()=>{setDraft(readCatalogCategories(legacyCategories));clear();}}/></Card>}<Card><Title>{id?'Изменить категорию':'Добавить категорию'}</Title><Field label="Название категории" value={name} onChange={setName}/><Field label="Слова в названии, через запятую" value={words} onChange={setWords}/><Label>Например: колонка, speaker. Если поле пустое, ищем по названию категории.</Label><View style={styles.actions}><Button disabled={busy} title={id?'Применить изменение':'Добавить категорию'} onPress={apply}/>{id&&<Button secondary title="Отмена изменения" onPress={clear}/>}</View></Card>{groupCatalogCategories(draft).map(group=>{
 const open=expandedGroup===group.id;
 if(group.entries.length===1){const {category}=group.entries[0];return categoryRow(category,category.name);}
 return <View key={group.id} style={{gap:8}}><Button secondary disabled={busy} title={group.name+(open?' −':' +')} onPress={()=>setExpandedGroup(open?undefined:group.id)}/>
  {open&&<View style={{paddingLeft:12,gap:8}}>{group.entries.map(({category,label})=>categoryRow(category,label))}</View>}</View>;
 })}{!draft.length&&<Label>Нет категорий. «Все товары» останется доступным.</Label>}{!!error&&<Label>{error}</Label>}</ScrollView><View style={{padding:16,borderTopWidth:1,borderTopColor:C.line}}><Button disabled={busy} title={busy?'Сохраняем…':'Сохранить категории'} onPress={()=>void save()}/></View></View></View></Modal>;
}
