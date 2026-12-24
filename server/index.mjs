import {handleDeviceSync} from './device-sync.mjs';
import {fork} from 'node:child_process';
import {recognize} from './ocr.mjs';
import http from 'node:http';
import fs from 'node:fs/promises';
import { existsSync, createReadStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(PROJECT_ROOT, 'dist');
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(PROJECT_ROOT, 'data');
const NOTES_DIR = path.join(DATA_DIR, 'notes');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const LIBRARY_PATH = path.join(DATA_DIR, 'library.json');
const PORT = Number(process.env.PORT) || 18420;
const HOST = process.env.FOLIO_HOST || '127.0.0.1';

const JSON_BODY_LIMIT = 25 * 1024 * 1024;
const BINARY_BODY_LIMIT = 150 * 1024 * 1024;

const SUBJECT_PALETTE = [
  '#2B8AE2',
  '#34C759',
  '#FF9500',
  '#FF3B30',
  '#AF52DE',
  '#5856D6',
  '#FF2D55',
  '#00C7BE',
  '#A2845E',
];

const IGNORED_DIRS = new Set([
  '.git',
  '.svn',
  '$RECYCLE.BIN',
  'System Volume Information',
  'node_modules',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

function getDefaultOneDrivePath() {
  const base = process.env.OneDrive || process.env.OneDriveConsumer || process.env.OneDriveCommercial || '';
  if (!base) return '';
  const notabilityDir = path.join(base, 'Notability');
  try {
    if (existsSync(notabilityDir)) return notabilityDir;
  } catch {
    // Ignore access errors when probing default OneDrive folder
  }
  return notabilityDir;
}

function makeId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function isSafeSegment(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 160 &&
    !value.includes('..') &&
    /^[a-zA-Z0-9._-]+$/.test(value)
  );
}

function getNoteDir(noteId) {
  if (!isSafeSegment(noteId)) {
    throw Object.assign(new Error('Invalid noteId'), { status: 400 });
  }
  return path.join(NOTES_DIR, noteId);
}

const RECOMMENDED_FONTS = [
  'Noto Sans SC',
  'Microsoft YaHei',
  'Microsoft YaHei UI',
  'DengXian',
  'Noto Serif SC',
  'SimHei',
  'Segoe UI Variable Text',
];

let cachedSystemFonts = null;

function listSystemFonts() {
  if (cachedSystemFonts) return Promise.resolve(cachedSystemFonts);
  return new Promise((resolve) => {
    const psScript = [
      'Add-Type -AssemblyName System.Drawing',
      '$names = (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name } | Sort-Object -Unique',
      '$names -join "`n"',
    ].join('; ');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 10000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve(RECOMMENDED_FONTS);
          return;
        }
        const fonts = String(stdout)
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (fonts.length > 0) {
          cachedSystemFonts = fonts;
          resolve(fonts);
        } else {
          resolve(RECOMMENDED_FONTS);
        }
      }
    );
  });
}

async function ensureDataDirs() {
  await fs.mkdir(NOTES_DIR, { recursive: true });
  if (!existsSync(CONFIG_PATH)) {
    const initialConfig = {
      oneDrivePath: getDefaultOneDrivePath(),
      theme: 'light',
      fontFamily: 'Noto Sans SC',
      fontScale: 100,
      lastSyncAt: null,
      lastSyncSummary: null,
    };
    await writeJsonAtomic(CONFIG_PATH, initialConfig);
  }
  if (!existsSync(LIBRARY_PATH)) {
    const initialLibrary = {
      dividers: [],
      subjects: [],
      notes: [],
    };
    await writeJsonAtomic(LIBRARY_PATH, initialLibrary);
  }
}

async function readJson(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJsonAtomic(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

async function getConfig() {
  const fallback = {
    oneDrivePath: getDefaultOneDrivePath(),
    theme: 'light',
    fontFamily: 'Noto Sans SC',
    fontScale: 100,
    lastSyncAt: null,
    lastSyncSummary: null,
  };
  const cfg = await readJson(CONFIG_PATH, fallback);
  return { ...fallback, ...cfg };
}

async function getLibrary() {
  const lib=JSON.parse(await fs.readFile(LIBRARY_PATH,'utf8'));
  if(!Array.isArray(lib.notes))throw new Error('笔记索引异常，已停止写入');
  return {
    ignoredSources:lib.ignoredSources||[],
    dividers: Array.isArray(lib.dividers) ? lib.dividers : [],
    subjects: Array.isArray(lib.subjects) ? lib.subjects : [],
    notes: Array.isArray(lib.notes) ? lib.notes : [],
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

function readRawBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const buf = await readRawBody(req, JSON_BODY_LIMIT);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw Object.assign(new Error('无效的 JSON 数据'), { status: 400 });
  }
}

function createBlankPage(template = {}) {
  return {
    id: makeId('pg'),
    type: 'blank',
    width: Number(template.width) || 612,
    height: Number(template.height) || 792,
    paperType: template.paperType || 'lined',
    paperColor: template.paperColor || '#FFFFFF',
    lineSpacing: Number(template.lineSpacing) || 28,
    strokes: [],
    textBoxes: [],
    stickyNotes: [],
    images: [],
  };
}

function computeDocHasEdits(doc, hasSourcePdf) {
  if (!doc || !Array.isArray(doc.pages)) return false;
  for (const p of doc.pages) {
    if (
      (p.strokes && p.strokes.length > 0) ||
      (p.shapes && p.shapes.length > 0) ||
      (p.textBoxes && p.textBoxes.length > 0) ||
      (p.stickyNotes && p.stickyNotes.length > 0) ||
      (p.images && p.images.length > 0) ||
      Boolean(p.docText && p.docText.trim()) ||
      Boolean(p.freeText && p.freeText.trim())
    ) {
      return true;
    }
    if (hasSourcePdf && p.type === 'blank') {
      return true;
    }
  }
  return false;
}

function normalizeRelPath(rel) {
  return rel.replace(/\\/g, '/').replace(/^\/+/, '');
}

async function scanPdfFiles(rootDir,errors=[]) {
  const results = [];
  async function walk(currentDir) {
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch (err) {
      if (currentDir === rootDir) throw err;
      errors.push({file:path.relative(rootDir,currentDir),message:err.message});
      return;
    }
    for (const entry of entries) {
      const name = entry.name;
      if (name.startsWith('.') && name !== '.note') continue;
      if (IGNORED_DIRS.has(name)) continue;
      const fullPath = path.join(currentDir, name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && name.toLowerCase().endsWith('.pdf')) {
        try {
          const stat = await fs.stat(fullPath);
          const relPath = normalizeRelPath(path.relative(rootDir, fullPath));
          const dirPart = normalizeRelPath(path.dirname(relPath));
          const subjectRelPath = dirPart === '.' ? '' : dirPart;
          results.push({
            fullPath,
            relPath,
            fileName: name,
            title: name.slice(0, -4),
            subjectRelPath,
            subjectDisplayName: subjectRelPath ? subjectRelPath.split('/').join(' / ') : 'OneDrive 导入',
            ctimeMs: stat.ctimeMs, mtimeMs: stat.mtimeMs,
            size: stat.size,
          });
        } catch (err) {
          errors.push({file:name,message:err.message});
        }
      }
    }
  }
  await walk(rootDir);
  results.sort((a, b) => a.relPath.localeCompare(b.relPath, 'zh-CN'));
  return results;
}

function formatDateTag(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function copyDirRecursive(src, dst) {
  await fs.mkdir(dst, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(s, d);
    } else if (entry.isFile()) {
      await fs.copyFile(s, d);
    }
  }
}

function pickWindowsFolder() {
  return new Promise((resolve) => {
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
      '$dlg.Description = "选择 OneDrive 中的 Notability 备份文件夹"',
      '$dlg.ShowNewFolderButton = $false',
      '$res = $dlg.ShowDialog()',
      'if ($res -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dlg.SelectedPath) }',
    ].join('; ');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-Command', psScript],
      { timeout: 120000, windowsHide: true },
      (err, stdout) => {
        if (err) {
          resolve({ canceled: true, path: '', error: err.message });
          return;
        }
        const selected = String(stdout || '').trim();
        if (!selected) {
          resolve({ canceled: true, path: '' });
        } else {
          resolve({ canceled: false, path: selected });
        }
      }
    );
  });
}

async function previewOneDrive(targetPath) {
  const cleanPath = String(targetPath || '').trim();
  if (!cleanPath) {
    return {
      exists: false,
      path: cleanPath,
      error: '请先输入或选择 OneDrive 文件夹路径',
      totalPdfs: 0,
      newFiles: [],
      updatedFiles: [],
      unchangedCount: 0,
      subjectsDetected: [],
    };
  }
  let stat;
  try {
    stat = await fs.stat(cleanPath);
  } catch (err) {
    const msg =
      err?.code === 'EACCES' || err?.code === 'EPERM'
        ? '无权限访问该文件夹，请确认路径或直接在 Windows 桌面启动本软件'
        : '未找到该文件夹，请确认 OneDrive 已同步并检查路径是否正确';
    return {
      exists: false,
      path: cleanPath,
      error: msg,
      totalPdfs: 0,
      newFiles: [],
      updatedFiles: [],
      unchangedCount: 0,
      subjectsDetected: [],
    };
  }
  if (!stat.isDirectory()) {
    return {
      exists: false,
      path: cleanPath,
      error: '指定路径不是文件夹',
      totalPdfs: 0,
      newFiles: [],
      updatedFiles: [],
      unchangedCount: 0,
      subjectsDetected: [],
    };
  }

  let files;
  try {
    files = await scanPdfFiles(cleanPath);
  } catch (err) {
    return {
      exists: false,
      path: cleanPath,
      error: err?.code === 'EACCES' || err?.code === 'EPERM' ? '读取文件夹权限不足' : `扫描失败：${err.message}`,
      totalPdfs: 0,
      newFiles: [],
      updatedFiles: [],
      unchangedCount: 0,
      subjectsDetected: [],
    };
  }

  const lib = await getLibrary();
  const noteByRel = new Map();
  for (const n of lib.notes) {
    if (n.importedFrom === 'onedrive' && n.sourceRelPath && !n.isSyncCopy) {
      noteByRel.set(sourceKey(n.sourceRelPath), n);
    }
  }

  const newFiles = [];
  const updatedFiles = [];
  let unchangedCount = 0;
  const subjectSet = new Set();

  for (const f of files) {
    subjectSet.add(f.subjectDisplayName);
    const existing = noteByRel.get(sourceKey(f.relPath));
    if (!existing) {
      newFiles.push({
        relPath: f.relPath,
        title: f.title,
        subject: f.subjectDisplayName,
        size: f.size,
        mtimeMs: f.mtimeMs,
      });
    } else if (
      changed(existing,f)
    ) {
      updatedFiles.push({
        relPath: f.relPath,
        title: f.title,
        subject: f.subjectDisplayName,
        noteId: existing.id,
        hasLocalEdits: Boolean(existing.hasLocalEdits),
        size: f.size,
        mtimeMs: f.mtimeMs,
      });
    } else {
      unchangedCount += 1;
    }
  }

  return {
    exists: true,
    path: cleanPath,
    totalPdfs: files.length,
    newFiles,
    updatedFiles,
    unchangedCount,
    subjectsDetected: Array.from(subjectSet).sort((a, b) => a.localeCompare(b, 'zh-CN')),
  };
}

function serialQueue() {
  let tail = Promise.resolve();
  return job => {
    const result = tail.then(job);
    tail = result.catch(() => {});
    return result;
  };
}
const runOCR=serialQueue();const write = serialQueue();
const syncQueue = serialQueue();
const sourceKey = rel => normalizeRelPath(rel).toLowerCase();
const sourceMap = lib => new Map(lib.notes.filter(n=>n.importedFrom==='onedrive' && !n.isSyncCopy && n.sourceRelPath)
  .map(n=>[sourceKey(n.sourceRelPath),n]));
const changed = (n,f) => n.sourceSize!==f.size || Math.abs(n.sourceMtimeMs-f.mtimeMs)>0.01 ||
  (n.sourceCtimeMs!=null && Math.abs(n.sourceCtimeMs-f.ctimeMs)>0.01);
const status = {running:false,checkedAt:null,problem:null,revision:crypto.randomUUID()};
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
async function hashFile(file) {
  const hash=crypto.createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function stagePdf(f,temp) {
  await fs.copyFile(f.fullPath,temp);
  const stat=await fs.stat(f.fullPath);
  const bytes=await fs.readFile(temp);
  if (stat.size!==f.size || bytes.length!==f.size || stat.mtimeMs!==f.mtimeMs ||
      !bytes.subarray(0,1024).includes('%PDF-') || !bytes.subarray(-4096).includes('%%EOF'))
    throw new Error('PDF 尚未完整下载');
  const {PDFDocument}=await import('pdf-lib');
  const pdf=await PDFDocument.load(bytes,{updateMetadata:false,ignoreEncryption:true});
  if(!pdf.getPageCount())throw new Error('PDF 没有可读页面');
  f.ctimeMs=stat.ctimeMs;
  return digest(bytes);
}

function ensureFolder(lib,f,summary) {
  const rel=f.subjectRelPath||'__ROOT__';
  let sub=lib.subjects.find(s=>s.sourceRelPath && sourceKey(s.sourceRelPath)===sourceKey(rel))
    || lib.subjects.find(s=>s.name===f.subjectDisplayName);
  if (!sub) {
    sub={id:makeId('sub'),name:f.subjectDisplayName,color:SUBJECT_PALETTE[lib.subjects.length%SUBJECT_PALETTE.length],
      dividerId:null,order:lib.subjects.length,sourceRelPath:rel};
    lib.subjects.push(sub);
    summary.subjectsCreated++;
  }
  return sub.id;
}

async function syncOneDrive(targetPath,updateMode='preserve_annotations',automatic=false) {
  return syncQueue(async()=>{
    const cleanPath=String(targetPath||'').trim();
    const cfg=await getConfig();
    if(automatic && (!cfg.autoImport || cfg.oneDrivePath!==cleanPath)) return;
    if(!cleanPath)throw Object.assign(new Error('请先选择备份文件夹'),{status:400});
    status.running=true;
    const errors=[];
    const summary={imported:0,updated:0,skipped:0,subjectsCreated:0};
    try {
      const files=await scanPdfFiles(cleanPath,errors);
      const keys=new Set(files.map(f=>sourceKey(f.relPath)));
      const initial=await getLibrary();
      const byPath=sourceMap(initial);
      const removed=[...byPath].filter(([key])=>!keys.has(key)).map(([,n])=>n);
      const now=new Date().toISOString();
      for (const f of files) {
        const key=sourceKey(f.relPath);
        const prev=byPath.get(key);
        if(prev && !changed(prev,f) && existsSync(path.join(getNoteDir(prev.id),'source.pdf'))){
          summary.skipped++;continue;
        }
        if(automatic && initial.ignoredSources.includes(key)){summary.skipped++;continue}
        const temp=path.join(NOTES_DIR,'.incoming-'+crypto.randomUUID()+'.tmp');
        try {
          const hash=await stagePdf(f,temp);
          // Match a moved original only when its old path disappeared and the content matches.
          let match=prev;
          if(!match){
            const candidates=[];
            for(const n of removed.filter(n=>n.sourceSize===f.size)){
              const h=n.sourceHash||await hashFile(path.join(getNoteDir(n.id),'source.pdf')).catch(()=>null);
              if(h===hash)candidates.push(n);
            }
            if(candidates.length===1)match=candidates[0];
          }
          const oldFile=match && path.join(getNoteDir(match.id),'source.pdf');
          const oldHash=oldFile && existsSync(oldFile) ? match.sourceHash||await hashFile(oldFile) : null;
          const proceed=await write(async()=>{
            const latest=await getConfig();
            if(automatic && (!latest.autoImport || cleanPath!==latest.oneDrivePath))return false;
            const lib=await getLibrary();
            const current=sourceMap(lib);
            const existing=match?current.get(sourceKey(match.sourceRelPath)):current.get(key);
            if((match && existing?.id!==match.id) || (!match && existing) ||
              (automatic && lib.ignoredSources.includes(key))){summary.skipped++;return true}
            const stat=await fs.stat(f.fullPath);
            if(stat.size!==f.size || stat.mtimeMs!==f.mtimeMs || stat.ctimeMs!==f.ctimeMs)
              throw new Error('文件仍在同步');
            const meta={sourceRelPath:f.relPath,sourceSize:f.size,sourceMtimeMs:f.mtimeMs,sourceCtimeMs:f.ctimeMs};
            let action='skipped';
            if(!existing || (updateMode==='copy_new' && hash!==oldHash)){
              const id=makeId('note'),dir=getNoteDir(id);
              await fs.mkdir(path.join(dir,'assets'),{recursive:true});
              await fs.rename(temp,path.join(dir,'source.pdf'));
              await writeJsonAtomic(path.join(dir,'doc.json'),{version:1,initializedFromPdf:false,pages:[]});
              lib.notes.push({id,title:existing?f.title+' (更新 '+formatDateTag()+')':f.title,
                subjectId:existing?.subjectId||ensureFolder(lib,f,summary),starred:false,createdAt:now,updatedAt:now,
                hasSourcePdf:true,importedFrom:'onedrive',...meta,sourceHash:hash,pageCount:0,hasLocalEdits:false,
                ...(existing?{isSyncCopy:true}:{})});
              if(existing)Object.assign(existing,meta);
              action=existing?'updated':'imported';
            } else {
              if(oldHash!==hash){
                // The source and annotation files are independent. Never rewrite doc.json here.
                if(oldHash)await fs.copyFile(oldFile,path.join(getNoteDir(existing.id),'previous.pdf'));
                await fs.rename(temp,oldFile);
                existing.updatedAt=now;
                existing.pdfRevision=crypto.randomUUID();
                await fs.unlink(path.join(getNoteDir(existing.id),'thumbnail.png')).catch(()=>{});
                action='updated';
              }
              if(key!==sourceKey(existing.sourceRelPath)){
                if(existing.title===path.posix.basename(existing.sourceRelPath).slice(0,-4))existing.title=f.title;
                action='updated';
              }
              Object.assign(existing,meta,{sourceHash:hash});
            }
            lib.ignoredSources=lib.ignoredSources.filter(k=>k!==key);
            await writeJsonAtomic(LIBRARY_PATH,lib);
            summary[action]++;
            if(action!=='skipped')status.revision=crypto.randomUUID();
            if(match && !prev)removed.splice(removed.indexOf(match),1);
            return true;
          });
          if(!proceed)break;
        } catch(err){errors.push({file:f.relPath,message:err.message})}
        finally{await fs.unlink(temp).catch(()=>{})}
      }
      const config=await write(async()=>{
        const fresh=await getConfig();
        if(!automatic || (fresh.autoImport && cleanPath===fresh.oneDrivePath && (summary.imported||summary.updated))){
          fresh.oneDrivePath=cleanPath;
          fresh.lastSyncAt=new Date().toISOString();
          fresh.lastSyncSummary={...summary,failed:errors.length};
          await writeJsonAtomic(CONFIG_PATH,fresh);
        }
        return fresh;
      });
      status.problem=errors.length?errors.length+' 个项目未完成，下次检查时重试':null;
      return {...summary,errors,lastSyncAt:config.lastSyncAt,library:await getLibrary(),config};
    }catch(err){
      status.problem='无法检查备份目录，请确认 OneDrive 已运行且路径可用';
      throw err;
    }finally{status.running=false;status.checkedAt=new Date().toISOString()}
  });
}

let checking=false;
async function checkDrive(){
  if(checking||status.running)return;
  checking=true;
  try {
    const cfg=await getConfig();
    if(cfg.autoImport && cfg.oneDrivePath)await syncOneDrive(cfg.oneDrivePath,'preserve_annotations',true);
  }catch(err){console.warn('OneDrive:',err.message)}
  finally{checking=false}
}

async function handleApi(req, res, urlObj) {
  const method = req.method || 'GET';
  const pathname = urlObj.pathname;
  if (pathname.startsWith('/api/device-sync/')) {
    return handleDeviceSync(req,res,urlObj,{
      getLibrary,getNoteDir,readRawBody,writeJsonAtomic,libraryPath:LIBRARY_PATH,sendJson,
    });
  }

  if(method==='POST' && pathname==='/api/ocr'){
    if(req.headers['x-folio-ocr']!=='1'||!['zh','ja'].includes(urlObj.searchParams.get('lang')))return sendError(res,400,'无效请求');
    const bytes=await readRawBody(req,20*1024*1024);
    if(bytes.length<33||bytes.readUInt32BE(0)!==0x89504e47||bytes.readUInt32BE(16)>2600||bytes.readUInt32BE(20)>2600)return sendError(res,400,'图片尺寸无效');
    const text=await runOCR(()=>recognize(bytes,urlObj.searchParams.get('lang')));
    return sendJson(res,200,{text});
  }
  if(method==='POST'&&pathname==='/api/fulltext'){
    if(req.headers['x-folio-search']!=='1')return sendError(res,400,'无效请求');
    const body=await readJsonBody(req);
    if(!indexer?.connected)return sendError(res,503,'索引正在启动');
    const key=crypto.randomUUID();
    const timer=setTimeout(()=>{queries.delete(key);sendError(res,503,'索引处理中，请稍后重试')},20000);
    queries.set(key,{
      resolve:result=>{clearTimeout(timer);sendJson(res,200,result)},
      fail:message=>{clearTimeout(timer);if(!res.headersSent)sendError(res,503,message)},
    });
    indexer.send({key,q:String(body.q||'').slice(0,200),offset:body.offset});
    return;
  }
  // Health
  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      dataDir: DATA_DIR,
      port: PORT,
      defaultOneDrivePath: getDefaultOneDrivePath(),
    });
  }

  // System fonts list
  if (method === 'GET' && pathname === '/api/fonts') {
    const fonts = await listSystemFonts();
    return sendJson(res, 200, { fonts, recommended: RECOMMENDED_FONTS });
  }

  if(method==='GET' && pathname==='/api/onedrive/status'){
    const cfg=await getConfig();
    return sendJson(res,200,{...status,enabled:!!cfg.autoImport,path:cfg.oneDrivePath});
  }
  // Config
  if (method === 'GET' && pathname === '/api/config') {
    return sendJson(res, 200, await getConfig());
  }
  if (method === 'PUT' && pathname === '/api/config') {
    const body = await readJsonBody(req);
    const cfg = await getConfig();
    const updated = {
      ...cfg,
      ...(typeof body.autoImport==='boolean'?{autoImport:body.autoImport}:{}),
      ...(typeof body.oneDrivePath === 'string' ? { oneDrivePath: body.oneDrivePath.trim() } : {}),
      ...(body.theme === 'light' || body.theme === 'dark' ? { theme: body.theme } : {}),
      ...(typeof body.fontFamily === 'string' && body.fontFamily.trim()
        ? { fontFamily: body.fontFamily.trim() }
        : {}),
      ...(typeof body.fontScale === 'number' && Number.isFinite(body.fontScale)
        ? { fontScale: Math.max(85, Math.min(125, Math.round(body.fontScale))) }
        : {}),
    };
    await writeJsonAtomic(CONFIG_PATH, updated);
    if(updated.autoImport && (!cfg.autoImport || updated.oneDrivePath!==cfg.oneDrivePath))setImmediate(checkDrive);
    return sendJson(res, 200, updated);
  }

  // Folder picker
  if (method === 'POST' && pathname === '/api/pick-folder') {
    const result = await pickWindowsFolder();
    return sendJson(res, 200, result);
  }

  // OneDrive preview & sync
  if (method === 'GET' && pathname === '/api/onedrive/preview') {
    const cfg = await getConfig();
    const targetPath = urlObj.searchParams.get('path') ?? cfg.oneDrivePath;
    const preview = await previewOneDrive(targetPath);
    return sendJson(res, 200, preview);
  }
  if (method === 'POST' && pathname === '/api/onedrive/sync') {
    const body = await readJsonBody(req);
    const cfg = await getConfig();
    const targetPath = body.path ?? cfg.oneDrivePath;
    const updateMode = body.updateMode === 'copy_new' ? 'copy_new' : 'preserve_annotations';
    const result = await syncOneDrive(targetPath, updateMode);
    return sendJson(res, 200, result);
  }

  // Library
  if (method === 'GET' && pathname === '/api/library') {
    return sendJson(res, 200, await getLibrary());
  }

  // Dividers CRUD
  if (method === 'POST' && pathname === '/api/dividers') {
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim() || '新建分隔栏';
    const lib = await getLibrary();
    const divider = {
      id: makeId('div'),
      name,
      collapsed: false,
      order: lib.dividers.length,
    };
    lib.dividers.push(divider);
    await writeJsonAtomic(LIBRARY_PATH, lib);
    return sendJson(res, 201, divider);
  }
  const dividerMatch = pathname.match(/^\/api\/dividers\/([^/]+)$/);
  if (dividerMatch) {
    const id = decodeURIComponent(dividerMatch[1]);
    const lib = await getLibrary();
    const idx = lib.dividers.findIndex((d) => d.id === id);
    if (idx === -1) return sendError(res, 404, '分隔栏不存在');
    if (method === 'PUT') {
      const body = await readJsonBody(req);
      const d = lib.dividers[idx];
      if (typeof body.name === 'string' && body.name.trim()) d.name = body.name.trim();
      if (typeof body.collapsed === 'boolean') d.collapsed = body.collapsed;
      if (typeof body.order === 'number') d.order = body.order;
      await writeJsonAtomic(LIBRARY_PATH, lib);
      return sendJson(res, 200, d);
    }
    if (method === 'DELETE') {
      lib.dividers.splice(idx, 1);
      for (const s of lib.subjects) {
        if (s.dividerId === id) s.dividerId = null;
      }
      await writeJsonAtomic(LIBRARY_PATH, lib);
      return sendJson(res, 200, { ok: true });
    }
  }

  // Subjects CRUD
  if (method === 'POST' && pathname === '/api/subjects') {
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim() || '新建主题';
    const lib = await getLibrary();
    const subject = {
      id: makeId('sub'),
      name,
      color: typeof body.color === 'string' ? body.color : SUBJECT_PALETTE[lib.subjects.length % SUBJECT_PALETTE.length],
      dividerId: body.dividerId || null,
      order: lib.subjects.length,
    };
    lib.subjects.push(subject);
    await writeJsonAtomic(LIBRARY_PATH, lib);
    return sendJson(res, 201, subject);
  }
  const subjectMatch = pathname.match(/^\/api\/subjects\/([^/]+)$/);
  if (subjectMatch) {
    const id = decodeURIComponent(subjectMatch[1]);
    const lib = await getLibrary();
    const idx = lib.subjects.findIndex((s) => s.id === id);
    if (idx === -1) return sendError(res, 404, '主题不存在');
    if (method === 'PUT') {
      const body = await readJsonBody(req);
      const s = lib.subjects[idx];
      if (typeof body.name === 'string' && body.name.trim()) s.name = body.name.trim();
      if (typeof body.color === 'string') s.color = body.color;
      if (body.dividerId !== undefined) s.dividerId = body.dividerId || null;
      if (typeof body.order === 'number') s.order = body.order;
      await writeJsonAtomic(LIBRARY_PATH, lib);
      return sendJson(res, 200, s);
    }
    if (method === 'DELETE') {
      lib.subjects.splice(idx, 1);
      for (const n of lib.notes) {
        if (n.subjectId === id) n.subjectId = null;
      }
      await writeJsonAtomic(LIBRARY_PATH, lib);
      return sendJson(res, 200, { ok: true });
    }
  }

  // Import local PDF
  if (method === 'POST' && pathname === '/api/notes/import-pdf') {
    const buf = await readRawBody(req, BINARY_BODY_LIMIT);
    if (!buf.length) return sendError(res, 400, 'PDF 文件为空');
    const rawTitle = urlObj.searchParams.get('title') || '导入的 PDF';
    const title = rawTitle.replace(/\.pdf$/i, '').trim() || '导入的 PDF';
    const subjectId = urlObj.searchParams.get('subjectId') || null;
    const noteId = makeId('note');
    const noteDir = getNoteDir(noteId);
    await fs.mkdir(path.join(noteDir, 'assets'), { recursive: true });
    await fs.writeFile(path.join(noteDir, 'source.pdf'), buf);
    const doc = {
      version: 1,
      initializedFromPdf: false,
      pdfNeedsPageReconcile: false,
      pages: [],
    };
    await writeJsonAtomic(path.join(noteDir, 'doc.json'), doc);
    const nowIso = new Date().toISOString();
    const note = {
      id: noteId,
      title,
      subjectId: subjectId || null,
      starred: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      hasSourcePdf: true,
      importedFrom: 'local',
      pageCount: 0,
      hasLocalEdits: false,
    };
    const lib = await getLibrary();
    lib.notes.push(note);
    await writeJsonAtomic(LIBRARY_PATH, lib);
    return sendJson(res, 201, note);
  }

  // Create blank note
  if (method === 'POST' && pathname === '/api/notes') {
    const body = await readJsonBody(req);
    const title = String(body.title || '').trim() || `未命名笔记 ${formatDateTag()}`;
    const subjectId = body.subjectId || null;
    const paperTemplate = body.paperTemplate || {
      paperType: 'lined',
      paperColor: '#FFFFFF',
      lineSpacing: 28,
      width: 612,
      height: 792,
    };
    const noteId = makeId('note');
    const noteDir = getNoteDir(noteId);
    await fs.mkdir(path.join(noteDir, 'assets'), { recursive: true });
    const doc = {
      version: 1,
      initializedFromPdf: true,
      pdfNeedsPageReconcile: false,
      defaultPaper: paperTemplate,
      pages: [createBlankPage(paperTemplate)],
    };
    await writeJsonAtomic(path.join(noteDir, 'doc.json'), doc);
    const nowIso = new Date().toISOString();
    const note = {
      id: noteId,
      title,
      subjectId,
      starred: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      hasSourcePdf: false,
      pageCount: 1,
      hasLocalEdits: false,
    };
    const lib = await getLibrary();
    lib.notes.push(note);
    await writeJsonAtomic(LIBRARY_PATH, lib);
    return sendJson(res, 201, note);
  }

  // Note-specific routes
  const noteDupMatch = pathname.match(/^\/api\/notes\/([^/]+)\/duplicate$/);
  if (method === 'POST' && noteDupMatch) {
    const id = decodeURIComponent(noteDupMatch[1]);
    if (!isSafeSegment(id)) return sendError(res, 400, '无效的笔记 ID');
    const lib = await getLibrary();
    const orig = lib.notes.find((n) => n.id === id);
    if (!orig) return sendError(res, 404, '笔记不存在');
    const newId = makeId('note');
    await copyDirRecursive(getNoteDir(id), getNoteDir(newId));
    const nowIso = new Date().toISOString();
    const dup = {
      ...orig,
      id: newId,
      title: `${orig.title} 副本`,
      createdAt: nowIso,
      updatedAt: nowIso,
      isSyncCopy: true,
    };
    lib.notes.push(dup);
    await writeJsonAtomic(LIBRARY_PATH, lib);
    return sendJson(res, 201, dup);
  }

  const noteDocMatch = pathname.match(/^\/api\/notes\/([^/]+)\/doc$/);
  if (noteDocMatch) {
    const id = decodeURIComponent(noteDocMatch[1]);
    const noteDir = getNoteDir(id);
    const docPath = path.join(noteDir, 'doc.json');
    if (method === 'GET') {
      const lib = await getLibrary();
      const note = lib.notes.find((n) => n.id === id);
      if (!note) return sendError(res, 404, '笔记不存在');
      const doc = await readJson(docPath, {
        version: 1,
        initializedFromPdf: !note.hasSourcePdf,
        pages: note.hasSourcePdf ? [] : [createBlankPage()],
      });
      if(note.pdfRevision && note.pdfRevision!==doc.pdfRevision){
        doc.pdfNeedsPageReconcile=true;
        doc.pdfRevision=note.pdfRevision;
      }
      return sendJson(res, 200, doc);
    }
    if (method === 'PUT') {
      const body = await readJsonBody(req);
      const lib = await getLibrary();
      const note = lib.notes.find((n) => n.id === id);
      if (!note) return sendError(res, 404, '笔记不存在');
      await writeJsonAtomic(docPath, body);
      note.updatedAt = new Date().toISOString();
      if (Array.isArray(body.pages)) {
        note.pageCount = body.pages.length;
      }
      note.hasLocalEdits = computeDocHasEdits(body, note.hasSourcePdf);
      await writeJsonAtomic(LIBRARY_PATH, lib);
      return sendJson(res, 200, { ok: true, note });
    }
  }

  const notePdfMatch = pathname.match(/^\/api\/notes\/([^/]+)\/source\.pdf$/);
  if (method === 'GET' && notePdfMatch) {
    const id = decodeURIComponent(notePdfMatch[1]);
    const pdfPath = path.join(getNoteDir(id), 'source.pdf');
    if (!existsSync(pdfPath)) return sendError(res, 404, '未找到原始 PDF 文件');
    const stat = await fs.stat(pdfPath);
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store',
    });
    createReadStream(pdfPath).pipe(res);
    return;
  }

  const noteAssetsPostMatch = pathname.match(/^\/api\/notes\/([^/]+)\/assets$/);
  if (method === 'POST' && noteAssetsPostMatch) {
    const id = decodeURIComponent(noteAssetsPostMatch[1]);
    const assetsDir = path.join(getNoteDir(id), 'assets');
    await fs.mkdir(assetsDir, { recursive: true });
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    let ext = 'png';
    let dataBuf;
    if (contentType.includes('application/json')) {
      const body = await readJsonBody(req);
      const dataUrl = String(body.dataUrl || '');
      const m = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
      if (!m) return sendError(res, 400, '无效的图片数据');
      ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
      dataBuf = Buffer.from(m[2], 'base64');
    } else {
      if (contentType.includes('jpeg') || contentType.includes('jpg')) ext = 'jpg';
      else if (contentType.includes('webp')) ext = 'webp';
      else if (contentType.includes('gif')) ext = 'gif';
      else ext = 'png';
      dataBuf = await readRawBody(req, JSON_BODY_LIMIT);
    }
    if (!dataBuf.length) return sendError(res, 400, '图片内容为空');
    const assetFile = `img_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}.${ext}`;
    await fs.writeFile(path.join(assetsDir, assetFile), dataBuf);
    return sendJson(res, 201, { assetFile, url: `/api/notes/${encodeURIComponent(id)}/assets/${assetFile}` });
  }

  const noteAssetGetMatch = pathname.match(/^\/api\/notes\/([^/]+)\/assets\/([^/]+)$/);
  if (method === 'GET' && noteAssetGetMatch) {
    const id = decodeURIComponent(noteAssetGetMatch[1]);
    const filename = decodeURIComponent(noteAssetGetMatch[2]);
    if (!isSafeSegment(filename)) return sendError(res, 400, '无效的文件名');
    const filePath = path.join(getNoteDir(id), 'assets', filename);
    if (!existsSync(filePath)) return sendError(res, 404, '资源不存在');
    const ext = path.extname(filename).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'public, max-age=86400',
    });
    createReadStream(filePath).pipe(res);
    return;
  }

  const noteThumbPostMatch = pathname.match(/^\/api\/notes\/([^/]+)\/thumbnail$/);
  if (method === 'POST' && noteThumbPostMatch) {
    const id = decodeURIComponent(noteThumbPostMatch[1]);
    const noteDir = getNoteDir(id);
    await fs.mkdir(noteDir, { recursive: true });
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    let dataBuf;
    if (contentType.includes('application/json')) {
      const body = await readJsonBody(req);
      const dataUrl = String(body.dataUrl || '');
      const m = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
      if (!m) return sendError(res, 400, '无效的缩略图数据');
      dataBuf = Buffer.from(m[2], 'base64');
    } else {
      dataBuf = await readRawBody(req, 10 * 1024 * 1024);
    }
    if (!dataBuf.length) return sendError(res, 400, '缩略图为空');
    await fs.writeFile(path.join(noteDir, 'thumbnail.png'), dataBuf);
    return sendJson(res, 200, { ok: true });
  }

  const noteThumbGetMatch = pathname.match(/^\/api\/notes\/([^/]+)\/thumbnail\.png$/);
  if (method === 'GET' && noteThumbGetMatch) {
    const id = decodeURIComponent(noteThumbGetMatch[1]);
    const thumbPath = path.join(getNoteDir(id), 'thumbnail.png');
    if (!existsSync(thumbPath)) return sendError(res, 404, '暂无缩略图');
    const stat = await fs.stat(thumbPath);
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache',
    });
    createReadStream(thumbPath).pipe(res);
    return;
  }

  const noteMatch = pathname.match(/^\/api\/notes\/([^/]+)$/);
  if (noteMatch) {
    const id = decodeURIComponent(noteMatch[1]);
    if (!isSafeSegment(id)) return sendError(res, 400, '无效的笔记 ID');
    const lib = await getLibrary();
    const idx = lib.notes.findIndex((n) => n.id === id);
    if (idx === -1) return sendError(res, 404, '笔记不存在');
    if (method === 'GET') {
      return sendJson(res, 200, lib.notes[idx]);
    }
    if (method === 'PUT') {
      const body = await readJsonBody(req);
      const n = lib.notes[idx];
      if (typeof body.title === 'string' && body.title.trim()) n.title = body.title.trim();
      if (body.subjectId !== undefined) n.subjectId = body.subjectId || null;
      if (typeof body.starred === 'boolean') n.starred = body.starred;
      if (typeof body.pageCount === 'number') n.pageCount = body.pageCount;
      if (typeof body.hasLocalEdits === 'boolean') n.hasLocalEdits = body.hasLocalEdits;
      if (body.touch !== false) n.updatedAt = new Date().toISOString();
      await writeJsonAtomic(LIBRARY_PATH, lib);
      return sendJson(res, 200, n);
    }
    if (method === 'DELETE') {
      const deleted=lib.notes[idx];
      if(deleted.importedFrom==='onedrive' && !deleted.isSyncCopy && deleted.sourceRelPath)
        lib.ignoredSources.push(sourceKey(deleted.sourceRelPath));
      lib.notes.splice(idx, 1);
      await writeJsonAtomic(LIBRARY_PATH, lib);
      try {
        await fs.rm(getNoteDir(id), { recursive: true, force: true });
      } catch {
        // Ignore cleanup failure
      }
      return sendJson(res, 200, { ok: true });
    }
  }

  return sendError(res, 404, `未知接口: ${method} ${pathname}`);
}

async function serveStatic(res, pathname) {
  let rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  rel = rel.replace(/^\/+/, '');
  let filePath = path.resolve(DIST_DIR, rel);
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!existsSync(filePath) || (await fs.stat(filePath)).isDirectory()) {
    // SPA fallback
    filePath = path.join(DIST_DIR, 'index.html');
    if (!existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Folio frontend not built yet. Run npm run build first.');
      return;
    }
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
  });
  createReadStream(filePath).pipe(res);
}

await ensureDataDirs();

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    if (urlObj.pathname.startsWith('/api/')) {
      const origin = req.headers.origin;
      if (origin && /^(capacitor:\/\/localhost|ionic:\/\/localhost|http:\/\/localhost(:\d+)?|http:\/\/127\.0\.0\.1(:\d+)?)$/i.test(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-Folio-Search,X-Folio-Ocr');
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }
      const job=()=>handleApi(req,res,urlObj);
      if(req.method==='GET'||['/api/fulltext','/api/ocr','/api/onedrive/sync','/api/pick-folder'].includes(urlObj.pathname))await job();
      else await write(job);
      return;
    }
    await serveStatic(res, urlObj.pathname);
  } catch (err) {
    const status = err?.status || 500;
    if (!res.headersSent) {
      sendError(res, status, err?.message || '服务器内部错误');
    } else {
      res.end();
    }
  }
});

let indexer;
const queries=new Map();
function startIndex(){
 indexer=fork(path.join(__dirname,'fulltext.mjs'),[DATA_DIR],{windowsHide:true,stdio:['ignore','ignore','pipe','ipc']});
 indexer.stderr?.on('data',chunk=>{const msg=chunk.toString().trim();if(msg)console.warn('[fulltext]',msg)});
 indexer.on('message',result=>{const entry=queries.get(result.key);if(entry){queries.delete(result.key);entry.resolve(result)}});
 indexer.on('exit',()=>{
   for(const [key,entry] of queries){queries.delete(key);entry.fail('索引服务正在重启，请稍后重试')}
   setTimeout(startIndex,15000);
 });
}
server.listen(PORT, HOST, () => {
  startIndex();
  setTimeout(checkDrive,1500).unref();
  setInterval(checkDrive,60000).unref();
  console.log(`Folio server listening on http://${HOST}:${PORT}`);
  console.log(`Data directory: ${DATA_DIR}`);
});


