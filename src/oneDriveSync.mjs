import {resolveNoteConflict} from './noteSyncPlan.mjs';

export function revisionHeads(revisions) {
  const superseded = new Set(revisions.flatMap(revision => revision.parents));
  return revisions.filter(revision => !superseded.has(revision.revision));
}

export async function syncNotes({remote, local, conflictChoice, deviceKind, onProgress, items:prefetched, makeId = () => crypto.randomUUID()}) {
  const grouped = new Map();
  const items = prefetched ?? await remote.listRevisions();
  onProgress?.({done:0,total:items.length});
  for (const [index,item] of items.entries()) {
    const revision = await remote.downloadRevision(item);
    if (!revision.id || !Array.isArray(revision.parents) || !revision.hash || !revision.note || !revision.doc) {
      throw Error('OneDrive 中存在不完整的 Folio 文稿版本');
    }
    if (!grouped.has(revision.id)) grouped.set(revision.id, []);
    grouped.get(revision.id).push(revision);
    onProgress?.({done:index+1,total:items.length});
  }

  const ids = new Set([...await local.listIds(), ...grouped.keys()]);
  const skipped = [];
  for (const id of ids) {
    const current = await local.read(id);
    const all = grouped.get(id) || [];
    const heads = revisionHeads(all);
    if (!current && !heads.length) continue;
    const accepted = await local.getBaseline(id);
    if (heads.length === 1 && heads[0].hash === current?.hash) {
      await local.setBaseline(id, heads[0].revision);
      continue;
    }
    const baseline = all.find(revision => revision.revision === accepted);
    const localChanged = current && (!baseline || baseline.hash !== current.hash);
    const cloudChanged = heads.some(head => head.revision !== accepted);
    const parents = heads.map(head => head.revision);

    if (!heads.length || (localChanged && !cloudChanged)) {
      const revision = {...current, id, device:deviceKind, revision:makeId(), parents};
      await remote.uploadRevision(revision);
      await local.setBaseline(id,revision.revision);
      continue;
    }
    if (heads.length === 1 && !localChanged) {
      await local.apply(heads[0],current?.hash ?? null);
      continue;
    }

    // Keep the current edit in the cloud before showing the choice. If the
    // chooser is dismissed, each device can still recover both versions.
    if (localChanged && !heads.some(head => head.hash === current.hash)) {
      const revision = {...current, id, device:deviceKind, revision:makeId(), parents:accepted ? [accepted] : []};
      await remote.uploadRevision(revision);
      await local.setBaseline(id,revision.revision);
      heads.push(revision);
    }
    const ipad = heads.find(head => head.device === 'ipad');
    const desktop = heads.find(head => head.device === 'desktop');
    if (heads.length !== 2 || !ipad || !desktop) {
      skipped.push(id);
      continue;
    }
    const conflict = {kind:'conflict',ipad,desktop};
    const choice = await conflictChoice(conflict);
    if (!choice) { skipped.push(id); continue; }
    const selected = resolveNoteConflict(conflict,choice,makeId);
    const [winner,copy] = selected;
    if (copy) {
      const duplicate = await local.rehash({...copy,device:'ipad',parents:[]});
      await remote.uploadRevision(duplicate);
      await local.apply(duplicate,null);
    }
    const resolved = {...winner,revision:makeId(),parents:heads.map(head=>head.revision)};
    await remote.uploadRevision(resolved);
    await local.apply(resolved,current?.hash ?? null);
  }
  return {skipped};
}
