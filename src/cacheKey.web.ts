export async function getCacheKey(key:string){
 return window.storeDesktop?window.storeDesktop.storageGet(key):localStorage.getItem(key);
}
export async function setCacheKey(key:string,value:string){
 if(window.storeDesktop)await window.storeDesktop.storageSet(key,value);else localStorage.setItem(key,value);
}
