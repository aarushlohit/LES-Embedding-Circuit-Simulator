// Run-generation guard: an asynchronous build may only start a simulation if no Stop / project switch / newer Start happened
// since it began. A host compile cannot be interrupted midway, so its late result is discarded here. Created by AarushLohit.
export class BuildGuard {
  private gen = 0;
  /** Begin a new job; every older job becomes stale. */
  begin(): number { return ++this.gen; }
  /** Invalidate all pending jobs (Stop, project change, unmount). */
  cancel(): void { this.gen++; }
  isCurrent(token: number): boolean { return token === this.gen; }
}
/** Thrown inside an async build when its result is stale; callers swallow it silently (no UI change, no worker launch). */
export class StaleBuild extends Error { constructor() { super('stale build discarded'); } }
export async function guarded<T>(g: BuildGuard, token: number, p: Promise<T>): Promise<T> {
  const v = await p;
  if (!g.isCurrent(token)) throw new StaleBuild();
  return v;
}
