import type {Store} from './domain';

function reuseRows<T extends {id:string|number}>(before:T[],after:T[]):T[]{
 if(before===after)return before;
 const byId=new Map(before.map(row=>[row.id,row]));
 const rows=after.map(row=>{const previous=byId.get(row.id);return previous&&(previous===row||JSON.stringify(previous)===JSON.stringify(row))?previous:row;});
 return rows.length===before.length&&rows.every((row,index)=>row===before[index])?before:rows;
}

/** Keep unchanged row references; the server still controls additions, updates and deletions. */
export function reuseStore(before:Store|null|undefined,after:Store|null):Store|null{
 if(!before||!after)return after;
 const next:Store={...after,products:reuseRows(before.products,after.products),contacts:reuseRows(before.contacts,after.contacts),debts:reuseRows(before.debts,after.debts),movements:reuseRows(before.movements,after.movements),processed:after.processed};
 if(before.processed.length===after.processed.length&&before.processed.every((id,index)=>id===after.processed[index]))next.processed=before.processed;
 if(after.catalogCategories&&before.catalogCategories)next.catalogCategories=reuseRows(before.catalogCategories,after.catalogCategories);
 if(after.activity)next.activity=reuseRows(before.activity||[],after.activity);
 return Object.keys(next).length===Object.keys(before).length&&Object.entries(next).every(([key,value])=>value===before[key as keyof Store])?before:next;
}
