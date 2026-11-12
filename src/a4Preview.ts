/** Constrain desktop screen previews to an A4 sheet without affecting printing or mobile layouts. */
export function desktopA4Preview(html:string,enabled:boolean):string{
 if(!enabled)return html;
 const style='<style data-mobipart-a4-preview>@media screen{html{background:#e8ebee!important}body{box-sizing:border-box!important;width:210mm!important;max-width:210mm!important;min-height:297mm!important;margin:20px auto!important;padding:16mm 10mm!important;background:#fff!important;box-shadow:0 4px 24px rgba(0,0,0,.15)}}</style>';
 return /<\/head\s*>/i.test(html)?html.replace(/<\/head\s*>/i,style+'$&'):style+html;
}
