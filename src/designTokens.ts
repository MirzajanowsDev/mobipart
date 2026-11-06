import {Platform} from 'react-native';

/** Shared presentation tokens: warm light mode and Discord-inspired dark mode. */
export const palette={
 light:{bg:'#F7F9FA',ink:'#17233C',muted:'#637087',green:'#147A49',mint:'#E6F4EC',line:'#DFE5EB',red:'#BF4141',white:'#FFFFFF',input:'#FFFFFF',error:'#FCEDEA',onAccent:'#FFFFFF',accent:'#147A49',accentHover:'#10653D',onPrimary:'#FFFFFF',peach:'#FFE7D5',coral:'#F58C73',chartTeal:'#52B8AB',shadow:'#17233C',scrim:'#17233C66',popup:'#17233C',onPopup:'#FFFFFF',onDanger:'#FFFFFF'},
 dark:{bg:'#313338',ink:'#F2F3F5',muted:'#B5BAC1',green:'#B4BCFF',mint:'#3D4163',line:'#464950',red:'#FF9B9F',white:'#2B2D31',input:'#1E1F22',error:'#4B2D34',onAccent:'#1E1F22',accent:'#5865F2',accentHover:'#4752C4',onPrimary:'#FFFFFF',peach:'#D8B4F8',coral:'#F49EBA',chartTeal:'#64D9C1',shadow:'#111214',scrim:'#111214B3',popup:'#1E1F22',onPopup:'#F2F3F5',onDanger:'#1E1F22'},
};
export const design={
 font:Platform.OS==='web'?'Segoe UI':undefined,
 type:{caption:12,label:13,body:15,section:18,title:28,amount:24},
 space:{xs:4,sm:8,md:12,lg:16,xl:24,xxl:32},
 radius:{control:12,card:18,panel:20},
 desktop:{sidebar:250,cart:395,breakpoint:1050,cartBreakpoint:1250,form:740},
 motion:{feedback:140},
};
