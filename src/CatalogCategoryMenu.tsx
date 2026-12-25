import React from 'react';
import {catalogCategoryLabel,type CatalogCategoryGroup} from './catalogView';
import {ActionMenu,type MenuAction} from './ui';

export function CatalogCategoryMenu({groups,selected,onSelect,allLabel='Все товары',accessibilityLabel='Категории товаров',onOpen,extraItems=[]}:{
 groups:CatalogCategoryGroup[];selected:string;onSelect:(id:string)=>void;allLabel?:string;
 accessibilityLabel?:string;onOpen?:()=>void;extraItems?:MenuAction[];
}){
 const items:MenuAction[]=[
  {icon:'box',label:allLabel,onPress:()=>onSelect('')},
  ...groups.map(group=>{
   const entries=group.entries.map(({category,label})=>({icon:selected===category.id?'check':'box',label,onPress:()=>onSelect(category.id)}));
   if(entries.length===1)return {...entries[0],label:group.entries[0].category.name};
   return {icon:selected===group.id?'check':'box',label:group.name,onPress:()=>{},subItems:[
    {icon:selected===group.id?'check':'box',label:'Все в группе',onPress:()=>onSelect(group.id)},
    ...entries,
   ]};
  }),
  ...extraItems,
 ];
 return <ActionMenu ellipsis title={catalogCategoryLabel(groups,selected)||allLabel} accessibilityLabel={accessibilityLabel} onOpen={onOpen} items={items}/>;
}
