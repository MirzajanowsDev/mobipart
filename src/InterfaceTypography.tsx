import React,{createContext,useContext} from 'react';
import {StyleSheet,Text as NativeText,TextInput as NativeTextInput,useWindowDimensions,type TextProps,type TextInputProps} from 'react-native';

const CompactTypography=createContext(false);

export function InterfaceTypography({children}:{children:React.ReactNode}){
 const {width}=useWindowDimensions();
 return <CompactTypography.Provider value={width<600}>{children}</CompactTypography.Provider>;
}

function compactFont(size:number){
 return Math.max(10,size-(size>=20?3:2));
}

export function Text({style,...props}:TextProps){
 const compact=useContext(CompactTypography);
 if(!compact)return <NativeText {...props} style={style}/>;
 const {fontSize=14,lineHeight}=StyleSheet.flatten(style)??{};
 const size=compactFont(fontSize);
 return <NativeText {...props} style={[style,{fontSize:size,...(lineHeight===undefined?{}:{lineHeight:lineHeight-(fontSize-size)})}]}/>;
}

export type TextInput=React.ElementRef<typeof NativeTextInput>;
export const TextInput=React.forwardRef<TextInput,TextInputProps>(function TextInput({style,...props},ref){
 const compact=useContext(CompactTypography);
 const fontSize=compact?StyleSheet.flatten(style)?.fontSize??16:undefined;
 return <NativeTextInput {...props} ref={ref} style={fontSize===undefined?style:[style,{fontSize:compactFont(fontSize)}]}/>;
});
