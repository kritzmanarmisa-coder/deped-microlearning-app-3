// Metro in Expo 54 cannot resolve relative font URLs in CSS. Inline WOFF2 locally.
const fs = require('node:fs');
const path = require('node:path');
const dist = path.dirname(require.resolve('katex'));
const css = fs.readFileSync(path.join(dist, 'katex.min.css'), 'utf8')
  .replace(/src:url\((fonts\/[^)]+\.woff2)\)[^}]+/g, (_, file) =>
    'src:url(data:font/woff2;base64,' + fs.readFileSync(path.join(dist, file)).toString('base64') + ') format("woff2")');
if (css.includes('url(fonts/') || !css.includes('data:font/woff2')) throw Error('Check KaTeX font paths');
fs.writeFileSync('src/components/katex-local.css', css);
