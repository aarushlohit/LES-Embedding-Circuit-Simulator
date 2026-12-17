// Serial Plotter text format (as the Arduino IDE plots it): each line holds numbers separated by commas, spaces or tabs; an optional
// `label:value` (or `label=value`) names a series. Lines without any number are ignored. Created by AarushLohit.
export type PlotPoint = { labels: (string | null)[]; values: number[] };
export function parsePlotLine(line: string): PlotPoint | null {
  const labels: (string | null)[] = []; const values: number[] = [];
  for (const tok of line.trim().split(/[,\t ]+/)) {
    if (!tok) continue; const m = /^(?:([A-Za-z_][\w .\-]*)[:=])?(-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/.exec(tok); if (!m) continue;
    labels.push(m[1] ?? null); values.push(Number(m[2]));
  }
  return values.length ? { labels, values: values.slice(0, 8) } : null;
}
/** Incremental line splitter: feed text, get the lines completed so far (the unfinished tail is kept for the next call). */
export class PlotLines {
  private tail = '';
  feed(text: string): string[] { const s = this.tail + text; const parts = s.split(/\r?\n/); this.tail = parts.pop() ?? ''; if (this.tail.length > 400) this.tail = this.tail.slice(-400); return parts; }
}
