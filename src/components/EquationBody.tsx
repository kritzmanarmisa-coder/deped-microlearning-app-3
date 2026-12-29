'use dom';

import { useLayoutEffect, useRef } from 'react';
import renderMathInElement from 'katex/contrib/auto-render';
import './katex-local.css';

type Props = {
  content: string; color: string; size: number; lineHeight: number;
  choice?: boolean; weight: string; centered: boolean; dom?: import('expo/dom').DOMProps;
};

export default function EquationBody({ content, color, size, lineHeight, weight, centered, choice }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    // Prose must always be treated as untrusted text.
    node.textContent = content;
    try {
      renderMathInElement(node, {
        delimiters: [
          { left: '\\[', right: '\\]', display: true },
          { left: '\\(', right: '\\)', display: false },
          { left: '$$', right: '$$', display: true },
        ],
        throwOnError: false, trust: false, maxExpand: 500, maxSize: 8, errorColor: color,
      });
    } catch {
      node.textContent = content;
    }
    // A selectable answer must fit inside its tap target on narrow phones.
    function fit() {
      if (!node || !choice || !node.clientWidth) return;
      node.style.fontSize = size + 'px';
      if (node.scrollWidth > node.clientWidth) {
        node.style.fontSize = Math.max(12, Math.floor(size * node.clientWidth / node.scrollWidth)) + 'px';
      }
    }
    fit();
    let live = true;
    void document.fonts?.ready.then(()=>{ if(live) fit(); });
    window.addEventListener('resize', fit);
    return ()=>{ live=false; window.removeEventListener('resize',fit); };
  }, [content, color, size, choice]);
  return (
    <>
      <style>{'.buluhaton-math .katex{font-size:1.08em}.buluhaton-math .katex-display{margin:.55em 0;padding:.15em 0;min-width:max-content}'}</style>
      <div ref={ref} className="buluhaton-math" style={{
        width: '100%', minWidth: 0, maxWidth: '100%', color, fontSize: size,
        fontWeight: weight, fontFamily: 'system-ui, sans-serif', lineHeight: lineHeight + 'px',
        whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', overflowX: 'auto',
        textAlign: centered ? 'center' : 'left',
      }} />
    </>
  );
}
