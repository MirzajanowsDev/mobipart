export const loginLabel=(value?:string|null)=>value?.split('@')[0]||'Пользователь';
export const normalizeLogin=(value:string)=>value.trim().toLowerCase();
export const validLogin=(value:string)=>/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(value);
