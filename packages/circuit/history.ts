// Transactional undo/redo over immutable snapshots (blueprint §15). One user action = one transaction.
export type Tx<T> = { label: string; before: T; after: T };

export class History<T> {
  #past: Tx<T>[] = []; #future: Tx<T>[] = []; #state: T; readonly limit: number;
  constructor(initial: T, limit = 500) { this.#state = initial; this.limit = limit; }
  get state(): T { return this.#state; }
  get canUndo() { return this.#past.length > 0; }
  get canRedo() { return this.#future.length > 0; }
  get undoLabel() { return this.#past.at(-1)?.label; }
  get redoLabel() { return this.#future.at(-1)?.label; }
  get size() { return this.#past.length; }
  /** Apply atomically: if `fn` throws, state and history are untouched. No-op edits are not recorded. */
  apply(label: string, fn: (s: T) => T): T {
    const before = this.#state; const after = fn(before);
    if (after === before) return before;
    this.#past.push({ label, before, after }); if (this.#past.length > this.limit) this.#past.shift();
    this.#future = []; // divergent edit invalidates redo
    return (this.#state = after);
  }
  undo(): T { const tx = this.#past.pop(); if (tx) { this.#future.push(tx); this.#state = tx.before; } return this.#state; }
  redo(): T { const tx = this.#future.pop(); if (tx) { this.#past.push(tx); this.#state = tx.after; } return this.#state; }
}
