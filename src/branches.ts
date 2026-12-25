import AsyncStorage from '@react-native-async-storage/async-storage';
import {primarySupabase,oshSupabase} from './supabase';
import {selectBranchId,selectedBranchId,oshBranchId,primaryOshBranchId,karaBranchId,branchMode} from './branchSelection';
import {pendingOperations} from './repository';
import {demoId,demoMode} from './demoStore';
export type Branch={id:string;name:string;role:string};
export async function getBranches():Promise<Branch[]>{
 if(branchMode!=='combined'){
  const {data,error}=await primarySupabase.rpc('mobipart_branches');if(error)throw error;
  if(!Array.isArray(data))throw Error('Не удалось получить список филиалов');
  const id=branchMode==='osh'?oshBranchId:karaBranchId;
  const branches=(data as Branch[]).filter(branch=>branch.id===id);
  if(!branches.length)throw Error('У аккаунта нет доступа к этому филиалу');return branches;
 }
 const [primary,osh]=await Promise.all([primarySupabase.rpc('mobipart_branches'),oshSupabase.rpc('mobipart_branches')]);
 if(primary.error)throw primary.error;if(osh.error)throw osh.error;
 if(!Array.isArray(primary.data)||!Array.isArray(osh.data))throw Error('Не удалось получить список филиалов');
 const central=primary.data as Branch[],remote=osh.data as Branch[];
 const oshAllowed=central.some(x=>x.id===primaryOshBranchId);
 const branches=[...central.filter(x=>x.id!==primaryOshBranchId),...remote.filter(x=>oshAllowed&&x.id===oshBranchId)];
 if(!branches.length)throw Error('У аккаунта нет доступного филиала');return branches;
}
export async function initializeBranch():Promise<Branch[]>{
 if(demoMode){selectBranchId(demoId);return [{id:demoId,name:'Демо-магазин',role:'OWNER'}];}
 const {data:{session}}=await primarySupabase.auth.getSession();if(!session)throw Error('Войдите в аккаунт');
 const branches=await getBranches();const saved=await AsyncStorage.getItem('mobipart.branch.'+session.user.id);
 const requested=selectedBranchId()||saved;const migrated=requested===primaryOshBranchId?oshBranchId:requested;
 if(requested===primaryOshBranchId&&(await pendingOperations()).length)throw Error('Есть неподтверждённые операции старого филиала Ош. Их нужно проверить до перехода на новую базу.');
 const selected=branches.find(x=>x.id===migrated)||branches[0];selectBranchId(selected.id);
 await AsyncStorage.setItem('mobipart.branch.'+session.user.id,selected.id);return branches;
}
export async function setBranch(id:string){
 const {data:{session}}=await primarySupabase.auth.getSession();if(!session)throw Error('Войдите в аккаунт');
 const list=await getBranches();if(!list.some(branch=>branch.id===id))throw Error('Нет доступа к филиалу');
 await AsyncStorage.setItem('mobipart.branch.'+session.user.id,id);selectBranchId(id);
}
