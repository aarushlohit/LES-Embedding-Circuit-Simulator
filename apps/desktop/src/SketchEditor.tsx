// Minimal code editor: line numbers, Tab indents, error line highlight. Created by AarushLohit.
import { useRef } from 'react';

export function SketchEditor({ value, onChange, errorLine, file = 'sketch.ino' }: { value: string; onChange: (v: string) => void; errorLine: number; file?: string }) {
  const gutter = useRef<HTMLDivElement>(null); const ta = useRef<HTMLTextAreaElement>(null);
  const lines = value.split('\n').length;
  return (
    <div className="code-editor">
      <div className="code-gutter mono" ref={gutter} aria-hidden="true">
        {Array.from({ length: lines }, (_, i) => <div key={i} className={i + 1 === errorLine ? 'err' : ''}>{i + 1}</div>)}
      </div>
      <textarea ref={ta} className="mono code-text" spellCheck={false} value={value} aria-label={`${file} code editor`} wrap="off"
        onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Tab') {
            e.preventDefault(); const t = e.currentTarget; const s = t.selectionStart, en = t.selectionEnd;
            onChange(value.slice(0, s) + '  ' + value.slice(en)); requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 2; });
          }
        }} />
    </div>
  );
}
