// All 15 lab experiments with a plain availability badge (LES_MASTER_BLUEPRINT.md §11 Gate C).
// Read-only: listing an experiment here never makes it runnable. Data: packages/experiment-schema/manifests.
import { AVAILABILITY_LABEL, validateManifest, type ExperimentManifest } from '../../../packages/experiment-schema/index.ts';

const files = import.meta.glob('../../../packages/experiment-schema/manifests/*.json', { eager: true, import: 'default' });
const checked = Object.entries(files).map(([path, json]) => ({ path, r: validateManifest(json) }));
const manifests: ExperimentManifest[] = checked.flatMap((c) => (c.r.ok ? [c.r.manifest] : [])).sort((a, b) => a.id - b.id);
const broken = checked.filter((c) => !c.r.ok).map((c) => c.path.split('/').pop());

const row = { borderTop: '1px solid var(--line)', padding: '6px 0' } as const;

export function ExperimentCatalog() {
  return (
    <details className="note">
      <summary>All 15 lab experiments</summary>
      {broken.length > 0 && <p role="alert">Could not read: {broken.join(', ')}</p>}
      <ol style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label="All lab experiments and whether they run">
        {manifests.map((m) => (
          <li key={m.id} style={row}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', justifyContent: 'space-between' }}>
              <b style={{ color: 'var(--fg)' }}>{m.id}. {m.title}</b>
              <span className="badge" aria-label={`Availability: ${AVAILABILITY_LABEL[m.availability]}`}>{AVAILABILITY_LABEL[m.availability]}</span>
            </div>
            <div>{m.availabilityReason}</div>
            <details>
              <summary>Details</summary>
              <div>Manual pages {m.manualPages.from}–{m.manualPages.to} · {m.board}</div>
              <div>Checks: {m.expectedAssertions.join('; ')}</div>
              {m.knownLimitations.length > 0 && <div>Limits: {m.knownLimitations.join('; ')}</div>}
              {m.evidence.length > 0 && <div>Tests: {m.evidence.map((e) => e.testFile).filter((f, i, a) => a.indexOf(f) === i).join(', ')}</div>}
              <div>Faculty review: {m.reviewerSignOff ? `${m.reviewerSignOff.reviewer}, ${m.reviewerSignOff.date}` : 'not done'}</div>
            </details>
          </li>
        ))}
      </ol>
    </details>
  );
}
