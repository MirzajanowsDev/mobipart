export function frontCartEntries(cart:Record<string,number>,order:string[]):[string,number][]{
 const ids=[...new Set([...order,...Object.keys(cart).reverse()])];
 return ids.filter(id=>cart[id]>0).map(id=>[id,cart[id]]);
}
