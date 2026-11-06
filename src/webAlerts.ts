import {Alert,type AlertButton,type AlertOptions} from 'react-native';
// React Native Web does not implement native Alert dialogs. Keep every action usable on desktop.
Alert.alert=(title:string,message?:string,buttons?:AlertButton[],options?:AlertOptions)=>{
 const overlay=document.createElement('div');overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label',title);
 Object.assign(overlay.style,{position:'fixed',inset:'0',zIndex:'100000',background:'var(--crm-scrim)',display:'flex',alignItems:'center',justifyContent:'center',padding:'24px'});
 const previousFocus=document.activeElement as HTMLElement|null;
 const box=document.createElement('div');Object.assign(box.style,{background:'var(--crm-white)',borderRadius:'20px',border:'1px solid var(--crm-line)',padding:'24px',width:'min(480px,100%)',fontFamily:'Segoe UI,sans-serif',color:'var(--crm-ink)',boxShadow:'0 8px 24px color-mix(in srgb,var(--crm-shadow) 14%,transparent)'});
 const heading=document.createElement('h2');heading.textContent=title;box.append(heading);
 if(message){const body=document.createElement('p');body.textContent=message;body.style.whiteSpace='pre-wrap';body.style.lineHeight='1.5';box.append(body);}
 const actions=document.createElement('div');Object.assign(actions.style,{display:'flex',gap:'10px',flexWrap:'wrap',justifyContent:'flex-end',marginTop:'24px'});
 let closed=false;const close=()=>{if(closed)return;closed=true;overlay.remove();document.removeEventListener('keydown',escape);previousFocus?.focus();};
 const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&options?.cancelable!==false){event.preventDefault();close();options?.onDismiss?.();}if(event.key==='Tab'){const list=[...actions.querySelectorAll('button')],first=list[0],last=list[list.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}};
 for(const action of buttons?.length?buttons:[{text:'OK'}]){
  const button=document.createElement('button');button.textContent=action.text||'OK';Object.assign(button.style,{padding:'12px 18px',border:'0',borderRadius:'12px',cursor:'pointer',fontSize:'15px',background:action.style==='cancel'?'var(--crm-white)':action.style==='destructive'?'var(--crm-red)':'var(--crm-accent)',color:action.style==='cancel'?'var(--crm-green)':action.style==='destructive'?'var(--crm-onDanger)':'var(--crm-onPrimary)'});
  button.dataset.tone=action.style==='cancel'?'secondary':action.style==='destructive'?'danger':'primary';
  button.onclick=()=>{close();action.onPress?.();};actions.append(button);
 }
 box.append(actions);overlay.append(box);document.body.append(overlay);document.addEventListener('keydown',escape);const cancelIndex=buttons?.findIndex(button=>button.style==='cancel')??-1;(actions.children[cancelIndex>=0?cancelIndex:0] as HTMLButtonElement)?.focus();
};
