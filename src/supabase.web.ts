import {branchFetch,selectedBranchId,oshBranchId,branchMode} from './branchSelection';
import {createClient} from '@supabase/supabase-js';
const url=branchMode==='osh'?'https://sgqumdslrfwnenqdgfyh.supabase.co':process.env.EXPO_PUBLIC_SUPABASE_URL||'https://zgeltaghwswpquyxlpcu.supabase.co';
const key=branchMode==='osh'?'sb_publishable_tWvgiMNSc_RieNJKGbBUCg_8_zVor9c':process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY||'sb_publishable_g7sqYyDDMkbSpc1_pieIqw_udlAtvT8';
const storage={
 async getItem(key:string){return window.storeDesktop?window.storeDesktop.storageGet(key):localStorage.getItem(key);},
 async setItem(key:string,value:string){if(window.storeDesktop)await window.storeDesktop.storageSet(key,value);else localStorage.setItem(key,value);},
 async removeItem(key:string){if(window.storeDesktop)await window.storeDesktop.storageRemove(key);else localStorage.removeItem(key);},
};
export const primarySupabase=createClient(url,key,{global:{fetch:branchFetch},auth:{storageKey:"mobipart-auth-new",storage,autoRefreshToken:true,persistSession:true,detectSessionInUrl:false}});

export const oshSupabase=branchMode==='osh'?primarySupabase:createClient('https://sgqumdslrfwnenqdgfyh.supabase.co','sb_publishable_tWvgiMNSc_RieNJKGbBUCg_8_zVor9c',{global:{fetch:branchFetch},accessToken:async()=>{const {data}=await primarySupabase.auth.getSession();return data.session?.access_token||null;}});
const centralRpc=new Set(['store_staff','store_staff_add_login','store_staff_add_email','store_my_login']);
export const supabase=branchMode!=='combined'?primarySupabase:new Proxy(primarySupabase,{get(target,property){const client=selectedBranchId()===oshBranchId?oshSupabase:target;if(property==='auth'||property==='functions')return Reflect.get(target,property,target);if(property==='rpc')return (name:string,...args:unknown[])=>Reflect.apply((centralRpc.has(name)?target:client).rpc,centralRpc.has(name)?target:client,[name,...args]);const value=Reflect.get(client,property,client);return typeof value==='function'?value.bind(client):value;}}) as typeof primarySupabase;
