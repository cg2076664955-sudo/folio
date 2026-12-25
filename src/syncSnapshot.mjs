const fields = ['title','subjectId','hasSourcePdf','isWhiteboard','isDocNote','starred'];
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
  return value;
}
export async function rehash(snapshot) {
  const note = Object.fromEntries(fields.map(key=>[key,['hasSourcePdf','isWhiteboard','isDocNote','starred'].includes(key) ? Boolean(snapshot.note[key]) : snapshot.note[key] ?? null]));
  const {offlineVersion,offlineBase,pdfRevision,pdfNeedsPageReconcile,...doc} = snapshot.doc;
  const data = JSON.stringify(canonical({note,doc,files:snapshot.files}));
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data));
  const hash = Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
  return {...snapshot,hash};
}

export function referencedFiles(note,doc) {
  return [...new Set([
    ...(note.hasSourcePdf ? ['source.pdf'] : []),
    ...(doc.pages || []).flatMap(page => (page.images || []).map(image=>'assets/'+image.assetFile))
  ])];
}

export function encodeBlob(blob) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(reader.error);
    reader.onload=()=>resolve(reader.result);
    reader.readAsDataURL(blob);
  });
}

export function decodeBlob(data) {
  const match=/^data:([\w.+/-]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(data);
  if (!match) throw Error('OneDrive 附件格式无效');
  const raw=atob(match[2]);
  return new Blob([Uint8Array.from(raw,char=>char.charCodeAt(0))],{type:match[1]});
}
