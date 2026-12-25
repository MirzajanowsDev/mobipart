export const oshBranchId='815acd79-6c54-498a-b394-f9aa9bdbc67a';
export const primaryOshBranchId='4a40fd7a-596b-4b45-8b1f-0eef03ee9485';
export const karaBranchId='ff283a62-e04d-4832-8388-3a97bb69c009';
export const branchMode=process.env.EXPO_PUBLIC_BRANCH_MODE==='osh'?'osh':process.env.EXPO_PUBLIC_BRANCH_MODE==='kara'?'kara':'combined';
let selectedBranch: string | undefined;
export function selectedBranchId(){return selectedBranch;}
export function selectBranchId(id: string | undefined){selectedBranch=id;}
export const branchFetch: typeof fetch = (input, init) => {
 if(process.env.EXPO_PUBLIC_MOBIPART_DEMO==='1')return Promise.resolve(new Response(JSON.stringify({message:'Интеграция доступна в рабочей CRM.'}),{status:400,headers:{'Content-Type':'application/json'}}));
 const requestUrl=String(input instanceof Request?input.url:input);
 const headers=new Headers(init?.headers);
 if(selectedBranch&&requestUrl.includes('/rest/v1/'))headers.set('x-mobipart-branch',branchMode==='combined'&&requestUrl.includes('zgeltaghwswpquyxlpcu')&&selectedBranch===oshBranchId?primaryOshBranchId:selectedBranch);
 return fetch(input,{...init,headers});
};
