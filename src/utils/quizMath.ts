// Retain explicit tutor notation. Convert common legacy equation-only lines and dollar pairs.
export function quizMath(text: string): string {
  const fixed = text.replace(/\\\\(?=[()[\]]|(?:frac|sqrt|left|right|pm|cdot|times|pi|dfrac|tfrac)\b)/g,'\\')
    .replace(/\$\$([^$]+)\$\$/g,'\\[$1\\]')
    .replace(/\$([^$\n]+)\$/g,(all,body:string)=>/^[^$]*[=^_\\+*/]|^[a-z]$|^[\d.-]+$/.test(body.trim())?'\\('+body+'\\)':all);
  if (/\\[(\[]/.test(fixed)) return fixed;
  return fixed.split('\n').map(line=>{
    const expr=line.trim();
    const plain=expr.replace(/\\[A-Za-z]+/g,'').replace(/[xyabhkcrp]/gi,'');
    if (/[=^²√]|\\(?:frac|sqrt|dfrac|tfrac)|^\s*-?\d+\s*\/\s*\d+$/.test(expr) && !/[a-zA-Z]/.test(plain)) {
      const tex=expr.replace(/²/g,'^{2}').replace(/³/g,'^{3}').replace(/−/g,'-')
        .replace(/√(\d+)/g,'\\sqrt{$1}').replace(/^(-?\d+)\s*\/\s*(\d+)$/,'\\frac{$1}{$2}');
      return '\\('+tex+'\\)';
    }
    return line;
  }).join('\n');
}
