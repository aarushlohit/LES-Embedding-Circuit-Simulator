// Arduino sketch preprocessing for the real-compiler paths (WebAssembly mode): what the Arduino IDE does before handing .ino files to a
// C++ compiler. Adds `#include <Arduino.h>`, concatenates the .ino files, and generates function prototypes so functions can be used
// before they are defined. `#line` directives keep compiler diagnostics on the student's own file and line. Created by AarushLohit.

export type ProjectFile = { name: string; content: string };

/** Replace comments and string/char literals with spaces (newlines kept) so brace and paren scanning cannot be fooled by their contents. */
export function blank(src: string): string {
  let o = ''; let i = 0; const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') { o += ' '; i++; } continue; }
    if (c === '/' && d === '*') { while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { o += src[i] === '\n' ? '\n' : ' '; i++; } o += '  '; i += 2; continue; }
    if (c === '"' || c === "'") {
      const q = c; o += ' '; i++;
      while (i < n && src[i] !== q) { if (src[i] === '\\') { o += ' '; i++; } o += src[i] === '\n' ? '\n' : ' '; i++; }
      o += ' '; i++; continue;
    }
    o += c; i++;
  }
  return o;
}

const NOT_FN = /^(if|for|while|switch|else|do|return|class|struct|enum|union|namespace|typedef|using|template|extern|case|default|public|private|protected)\b/;

/** Prototypes for the functions defined at file scope in `src` (declarations only; default arguments are dropped, templates skipped). */
export function prototypes(src: string): { protos: string[]; firstFnOffset: number } {
  const b = blank(src); const protos: string[] = []; let first = -1;
  let depth = 0, paren = 0, stmtStart = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === '(') paren++; else if (c === ')') paren--;
    else if (c === '#' && depth === 0 && /^[ \t]*$/.test(b.slice(b.lastIndexOf('\n', i - 1) + 1, i))) { const e = b.indexOf('\n', i); i = e < 0 ? b.length : e; stmtStart = i + 1; continue; } // preprocessor line
    else if (c === '{') {
      if (depth === 0 && paren === 0) {
        const head = b.slice(stmtStart, i).trim();
        if (head && !NOT_FN.test(head) && head.includes('(') && /\)\s*(const|noexcept|override)?\s*(->\s*[\w:<>*&\s]+)?$/.test(head) && !/^[^(]*=/.test(head) && !/\[[^\]]*\]\s*\(/.test(head.split('(')[0] + '(')) {
          const m = /^([\w:<>,*&\s~]+?)\s*([A-Za-z_]\w*)\s*\(([\s\S]*)\)\s*(const|noexcept)?$/.exec(head);
          if (m && !/\btemplate\b/.test(src.slice(Math.max(0, stmtStart - 40), stmtStart + 10))) {
            const params = splitParams(m[3]).map((p) => p.replace(/\s*=\s*[^,]*$/, '').trim()).join(', ');
            protos.push(`${m[1].trim()} ${m[2]}(${params})${m[4] ? ' ' + m[4] : ''};`); if (first < 0) first = stmtStart + (b.slice(stmtStart).length - b.slice(stmtStart).trimStart().length);
          }
        }
      }
      depth++;
    } else if (c === '}') { depth = Math.max(0, depth - 1); if (depth === 0) stmtStart = i + 1; }
    else if (c === ';' && depth === 0 && paren === 0) stmtStart = i + 1;
  }
  return { protos, firstFnOffset: first };
}
function splitParams(s: string): string[] { const out: string[] = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '<' || ch === '(' || ch === '[') d++; else if (ch === '>' || ch === ')' || ch === ']') d--; if (ch === ',' && d === 0) { out.push(cur); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur); return out; }

/**
 * Build the C++ translation unit for the .ino files of a project (in order; the main sketch first). Other .cpp/.h files are compiled as they are.
 * Diagnostics reference the original file names and lines through `#line`.
 */
export function buildSketchCpp(inos: ProjectFile[]): string {
  let out = '#include <Arduino.h>\n';
  const bodies = inos.map((f) => ({ f, p: prototypes(f.content) }));
  const all = bodies.flatMap((b) => b.p.protos);
  let first = true;
  for (const { f, p } of bodies) {
    const safe = f.name.replace(/[^\w.\- ]/g, '_');
    if (first && all.length) {
      // prototypes go in front of the first function definition (after earlier type definitions) so user types are already declared
      const at = p.firstFnOffset >= 0 ? p.firstFnOffset : 0; const lineOf = (off: number) => f.content.slice(0, off).split('\n').length;
      out += `#line 1 "${safe}"\n${f.content.slice(0, at)}\n${all.join(' ')}\n#line ${lineOf(at)} "${safe}"\n${f.content.slice(at)}\n`;
    } else out += `#line 1 "${safe}"\n${f.content}\n`;
    first = false;
  }
  return out;
}
