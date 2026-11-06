import * as SecureStore from 'expo-secure-store';
export const getCacheKey=(key:string)=>SecureStore.getItemAsync(key);
export const setCacheKey=(key:string,value:string)=>SecureStore.setItemAsync(key,value);
