import {branchFetch,selectedBranchId,oshBranchId,branchMode} from './branchSelection';
import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import {createClient} from '@supabase/supabase-js';

const url=branchMode==='osh'?'https://sgqumdslrfwnenqdgfyh.supabase.co':process.env.EXPO_PUBLIC_SUPABASE_URL||'https://zgeltaghwswpquyxlpcu.supabase.co';
const publishableKey=branchMode==='osh'?'sb_publishable_tWvgiMNSc_RieNJKGbBUCg_8_zVor9c':process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY||'sb_publishable_g7sqYyDDMkbSpc1_pieIqw_udlAtvT8';

const secureStorage={
 async getItem(key:string){const v=await SecureStore.getItemAsync(key);if(v!==null)return v;const legacy=await AsyncStorage.getItem(key);if(legacy){await SecureStore.setItemAsync(key,legacy);await AsyncStorage.removeItem(key);}return legacy;},
 async setItem(key:string,value:string){await SecureStore.setItemAsync(key,value);},
 async removeItem(key:string){await SecureStore.deleteItemAsync(key);await AsyncStorage.removeItem(key);}
};
export const primarySupabase=createClient(url,publishableKey,{
 global:{fetch:branchFetch},
 auth:{storageKey:"mobipart-auth-new",storage:secureStorage,autoRefreshToken:true,persistSession:true,detectSessionInUrl:false},
});

export const oshSupabase=branchMode==='osh'?primarySupabase:createClient('https://sgqumdslrfwnenqdgfyh.supabase.co','sb_publishable_tWvgiMNSc_RieNJKGbBUCg_8_zVor9c',{global:{fetch:branchFetch},accessToken:async()=>{const {data}=await primarySupabase.auth.getSession();return data.session?.access_token||null;}});
const centralRpc=new Set(['store_staff','store_staff_add_login','store_staff_add_email','store_my_login']);
export const supabase=branchMode!=='combined'?primarySupabase:new Proxy(primarySupabase,{get(target,property){const client=selectedBranchId()===oshBranchId?oshSupabase:target;if(property==='auth'||property==='functions')return Reflect.get(target,property,target);if(property==='rpc')return (name:string,...args:unknown[])=>Reflect.apply((centralRpc.has(name)?target:client).rpc,centralRpc.has(name)?target:client,[name,...args]);const value=Reflect.get(client,property,client);return typeof value==='function'?value.bind(client):value;}}) as typeof primarySupabase;
