/**
 * Plan synchronization against the last revision both devices accepted.
 * A null revision represents a note that has never existed on that device.
 * Deletions must have a revision of their own, just like edits.
 */
export function planNoteSync(base, ipad, desktop) {
  if (ipad?.revision === desktop?.revision) return { kind: 'equal' };
  const ipadChanged = ipad?.revision !== base?.revision;
  const desktopChanged = desktop?.revision !== base?.revision;
  if (ipadChanged && desktopChanged) return { kind: 'conflict', ipad, desktop };
  return ipadChanged ? { kind: 'sendToDesktop', note: ipad } : { kind: 'sendToIPad', note: desktop };
}

/** Both copies have independent IDs and the complete document and attachment set. */
export function resolveNoteConflict(conflict, choice, createId) {
  if (conflict.kind !== 'conflict') throw Error('No conflict to resolve');
  const { ipad, desktop } = conflict;
  if (choice === 'ipad') return [ipad];
  if (choice === 'desktop') return [desktop];
  if (choice !== 'both') throw Error('Invalid conflict choice');

  const survivors = [desktop, ipad].filter(snapshot => snapshot && !snapshot.deleted);
  if (survivors.length < 2) return survivors.length ? survivors : [desktop || ipad];
  const copy = structuredClone(ipad);
  copy.id = createId();
  copy.revision = createId();
  copy.note.id = copy.id;
  copy.note.title = (copy.note.title || '未命名笔记') + '（iPad 版）';
  return [desktop, copy];
}
