// Parse the ngspice `wrdata` table returned by the host (T07). Structure is validated before use; times go through the
// ADR 0008 policy, so unrepresentable runs are refused with a diagnostic and inputs are never changed. Created by AarushLohit.
import type { Sample } from '../../../../packages/protocol/index.ts';
import { secondsToContractNs } from '../../../../engines/analog/timebase.ts';

export const MAX_ROWS = 200_000;
export function spiceTableToSamples(table: string, runId: string): { samples: Sample[]; columns: string[]; maxShiftNs: number } {
  const lines = table.trim().split('\n'); if (lines.length < 2) throw new Error('ngspice returned no data rows');
  if (lines.length - 1 > MAX_ROWS) throw new Error(`ngspice returned more than ${MAX_ROWS} rows`);
  const cols = lines[0].trim().split(/\s+/);
  if (cols[0] !== 'time' || cols.length < 2 || cols.some((c) => !/^[vi]\([A-Za-z0-9_]{1,31}\)$|^time$/.test(c))) throw new Error(`unexpected ngspice header: ${lines[0].slice(0, 80)}`);
  if (new Set(cols).size !== cols.length) throw new Error(`duplicate ngspice column in header: ${lines[0].slice(0, 80)}`);
  const rows = lines.slice(1).map((l, i) => { const r = l.trim().split(/\s+/).map(Number);
    if (r.length !== cols.length || r.some((x) => !Number.isFinite(x))) throw new Error(`malformed ngspice row ${i + 1}`); return r; });
  const { ns, maxShiftNs } = secondsToContractNs(rows.map((r) => r[0]));
  const samples: Sample[] = [];
  cols.slice(1).forEach((col, k) => rows.forEach((row, i) => samples.push({ runId, channelId: `spice.${col.replace(/[()]/g, '_').replace(/_$/, '')}`, seq: i, timeNs: ns[i],
    clock: 'simulation', value: row[k + 1], unit: col.startsWith('v') ? 'V' : 'A', quality: 'estimated', source: 'behavioral' })));
  return { samples, columns: cols, maxShiftNs };
}
