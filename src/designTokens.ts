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

export const iosThemes={
 'ios-glass':{
  light:{bg:'#F2F2F7',white:'#FFFFFF',input:'#F4F4F8',ink:'#17171C',muted:'#555563',line:'#E3E3EA',mint:'#E2EBFC',green:'#075DC4',accent:'#075DC4',accentHover:'#064EA7'},
  dark:{bg:'#111115',white:'#202026',input:'#191920',ink:'#F5F5FA',muted:'#BCBCC8',line:'#393943',mint:'#263D60',green:'#9CCDFF',accent:'#1766CB',accentHover:'#1556AA'},
 },
 'ios-matte':{
  light:{bg:'#F2F2F7',white:'#FFFFFF',input:'#F2F2F7',ink:'#181A24',muted:'#555866',line:'#DDDDE7',mint:'#E6EDFC',green:'#0757B5',accent:'#0757B5',accentHover:'#064A9A'},
  dark:{bg:'#151517',white:'#222226',input:'#17171B',ink:'#F5F5FA',muted:'#C1C1CD',line:'#3D3D47',mint:'#2D3D57',green:'#A3CBFF',accent:'#195FBE',accentHover:'#144F9F'},
 },
} as const;
