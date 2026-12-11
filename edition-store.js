import { editorItems, layoutForView } from './edition-layout.js?v=9';

export const API_BASE = 'https://kse-architecture-archive.hsagpt.chatgpt.site/api/portfolio';
const editionNamespace = 'portfolio:curated-2026-12';
export const draftKey = editionNamespace + ':draft';
export const publishedKey = editionNamespace + ':published';
const publishedCache = editionNamespace + ':cached-edition';
const uploadDirectory = 'media/uploads/';
const localImages = new Map();
const uploadId = /^upload-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let database;
let preferredType;
let editingArchive;

export function emptyEdition() {
  return { version: 2, projects: {}, uploads: [] };
}

function migrate(previous, archive) {
  const edition = emptyEdition();
  const plateMap = scope => {
    const view = previous.views?.[scope];
    return { ...view?.mobile?.plates, ...view?.desktop?.plates };
  };
  const home = plateMap('images');
  for (const project of archive.projects) {
    const projectPlates = plateMap('project/' + project.no);
    const items = archive.items.filter(item => item.project === project.name);
    const sorted = items.filter(item => projectPlates[item.id]).sort((a, b) => {
      const first = projectPlates[a.id], second = projectPlates[b.id];
      return first.y - second.y || first.x - second.x;
    });
    const widths = {};
    for (const item of items) {
      const width = (projectPlates[item.id] || home[item.id])?.w;
      if (Number.isFinite(width) && width > 0 && width <= 1) widths[item.id] = width;
    }
    if (sorted.length || Object.keys(widths).length) {
      edition.projects[project.no] = { order: sorted.map(item => item.id), widths };
    }
  }
  return edition;
}

function editionFrom(value, archive) {
  if (value?.version === 1) return migrate(value, archive);
  if (value?.version !== 2 || !value.projects || Array.isArray(value.projects) || !Array.isArray(value.uploads)) {
    throw new Error('지원하지 않는 배치 형식입니다.');
  }
  return value;
}

function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
    const request = indexedDB.open(editionNamespace + ':draft-files', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('images', {keyPath: 'id'});
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => { database = undefined; throw error; });
  }
  return database;
}

async function storedImage(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction('images').objectStore('images').get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function storeImage(record) {
  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('images', 'readwrite');
    tx.objectStore('images').put(record);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('이미지를 보관할 수 없습니다.'));
  });
}

async function releaseUploaded(items) {
  if (!items.length) return;
  const db = await openDatabase();
  const tx = db.transaction('images', 'readwrite');
  await new Promise((resolve, reject) => {
    for (const {id} of items) tx.objectStore('images').delete(id);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  for (const {id} of items) {
    const cached = localImages.get(id);
    if (cached) {
      URL.revokeObjectURL(cached.src);
      URL.revokeObjectURL(cached.thumb);
      localImages.delete(id);
    }
  }
}

function cacheImage(record) {
  if (!record || localImages.has(record.id)) return;
  localImages.set(record.id, {
    src: URL.createObjectURL(record.full),
    thumb: URL.createObjectURL(record.small)
  });
}

function rasterType() {
  if (!preferredType) {
    const probe = document.createElement('canvas');
    probe.width = probe.height = 1;
    preferredType = probe.toDataURL('image/webp').startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
  }
  return preferredType;
}

async function encodeImage(image, edge, quality, type) {
  const width = image.videoWidth || image.naturalWidth;
  const height = image.videoHeight || image.naturalHeight;
  const ratio = Math.min(1, edge / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  if (type === 'image/jpeg') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, type, quality));
  if (!blob || blob.type !== type) throw new Error('이미지를 변환할 수 없습니다.');
  return { blob, width: canvas.width, height: canvas.height };
}

const motionTypes = { gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm' };

function loadVideoFrame(video, url) {
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timeout);
      video.onloadeddata = null;
      video.onerror = null;
    };
    const fail = () => {
      finish();
      reject(new Error('브라우저에서 이 영상을 읽을 수 없습니다. MP4(H.264) 또는 WebM으로 내보내 주세요.'));
    };
    const timeout = setTimeout(fail, 20000);
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.onloadeddata = () => {
      if (!video.videoWidth || !video.videoHeight) return fail();
      finish();
      resolve();
    };
    video.onerror = fail;
    video.src = url;
  });
}

// Keep the original bytes for time-based media. Canvas is used only for its poster.
export async function stageImage(file, project) {
  const extension = file.name.toLowerCase().split('.').pop();
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const tag = String.fromCharCode(...header);
  let motion = '';
  if (tag.startsWith('GIF87a') || tag.startsWith('GIF89a')) motion = 'gif';
  else if (tag.slice(4, 8) === 'ftyp' && (file.type === 'video/mp4' || extension === 'mp4')) motion = 'mp4';
  else if (header[0] === 26 && header[1] === 69 && header[2] === 223 && header[3] === 163 &&
           (file.type === 'video/webm' || extension === 'webm')) motion = 'webm';
  else if (file.type.startsWith('video/') || ['mp4','webm','gif'].includes(extension)) {
    throw new Error('GIF, MP4 또는 WebM 파일을 선택해 주세요.');
  }
  if (motion && file.size > 24 * 1024 * 1024) throw new Error('GIF와 영상은 파일당 24 MiB까지 추가할 수 있습니다.');
  const video = motion === 'mp4' || motion === 'webm';
  const image = video ? document.createElement('video') : new Image();
  const url = URL.createObjectURL(file);
  try {
    if (video) await loadVideoFrame(image, url);
    else {
      image.src = url;
      await image.decode();
    }
    const type = rasterType(), suffix = type === 'image/webp' ? '.webp' : '.jpg';
    const full = motion
      ? { blob: file.slice(0, file.size, motionTypes[motion]), width: image.videoWidth || image.naturalWidth,
          height: image.videoHeight || image.naturalHeight }
      : await encodeImage(image, 3200, .92, type);
    const small = await encodeImage(image, 720, .86, type);
    const id = 'upload-' + crypto.randomUUID();
    const record = {id, full: full.blob, small: small.blob};
    await storeImage(record);
    cacheImage(record);
    return {
      id, project, filename: file.name,
      src: uploadDirectory + id + (motion ? '.' + motion : suffix), thumb: uploadDirectory + id + '.thumb' + suffix,
      width: full.width, height: full.height, thumbWidth: small.width,
      title: '', caption: '', detail: ''
    };
  } finally {
    if (video) { image.removeAttribute('src'); image.load(); }
    URL.revokeObjectURL(url);
  }
}

function positionOrder(ids, positions) {
  if (!positions) return ids;
  return [...ids].sort((a, b) => {
    const first = positions[a], second = positions[b];
    if (!first || !second) return Number(Boolean(second)) - Number(Boolean(first));
    return first.y - second.y || first.x - second.x;
  });
}

export function applyEdition(archive, edition) {
  const uploads = edition.uploads.map(item => {
    const local = localImages.get(item.id);
    return { scale: 'medium', type: '', group: item.project + '/' + item.id, ...item,
      mediaType: motionTypes[item.src.split('.').pop()] || '',
      src: local?.src || mediaUrl(item.src), thumb: local?.thumb || mediaUrl(item.thumb) };
  });
  const all = archive.items.concat(uploads);
  const items = [];
  for (const project of archive.projects) {
    const settings = edition.projects[project.no];
    const deleted = new Set(Array.isArray(settings?.deleted) ? settings.deleted : []);
    const group = new Map(all.filter(item => item.project === project.name).map(item => [item.id, item]));
    const ids = new Set([...(settings?.order || []), ...group.keys()]);
    let index = 0;
    for (const id of positionOrder(ids, settings?.positions)) {
      const item = group.get(id);
      if (!item || deleted.has(id)) continue;
      items.push({ ...item, number: project.no + '.' + String(++index).padStart(2, '0'),
        displayWidth: settings?.widths?.[id] ?? item.displayWidth, position: settings?.positions?.[id],
        positionWidth: settings?.positionWidth });
    }
  }
  return { ...archive, items };
}

// Uploaded GIFs have a still poster, while the curated GIFs can have a lighter animated preview.
export function platePreview(item) {
  if (item.mediaType === 'image/gif' && !item.animatedThumb) return item.src;
  return item.thumb || item.src;
}

export function clearDraft() {
  try { localStorage.removeItem(draftKey); return true; }
  catch { return false; }
}

export function saveDraft(draft, base) {
  try {
    localStorage.setItem(draftKey, JSON.stringify({draft, base}));
    return true;
  } catch { return false; }
}

async function remoteEdition(archive) {
  const response = await fetch(API_BASE + '/edition', {
    cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(6500)
  });
  if (!response.ok) throw new Error('공개 배치를 읽을 수 없습니다.');
  const payload = await response.json();
  return editionFrom(payload.edition, archive);
}

function cacheEdition(edition) {
  try { localStorage.setItem(publishedCache, JSON.stringify(edition)); } catch { /* Browsing works without a cache. */ }
}

export async function loadPublishedEdition(archive) {
  try {
    const edition = await remoteEdition(archive);
    cacheEdition(edition);
    return edition;
  }
  catch {
    try { return editionFrom(JSON.parse(localStorage.getItem(publishedCache)), archive); }
    catch { /* First visit: use the edition bundled with the archive. */ }
    const response = await fetch('./layout-overrides.json', {cache: 'no-cache'});
    if (!response.ok) return emptyEdition();
    return editionFrom(await response.json(), archive);
  }
}

export async function loadEdition(archive) {
  editingArchive = archive;
  const published = await loadPublishedEdition(archive);
  let saved;
  try {
    const parsed = JSON.parse(localStorage.getItem(draftKey));
    if (parsed) saved = { base: editionFrom(parsed.base, archive), draft: editionFrom(parsed.draft, archive) };
  } catch { /* The published edition is usable without a local draft. */ }
  if (saved) {
    const liveIds = new Set(published.uploads.map(item => item.id));
    const pending = saved.draft.uploads.filter(item => !liveIds.has(item.id) && !localImages.has(item.id));
    await Promise.all(pending.map(async item => cacheImage(await storedImage(item.id))));
    return { published, ...saved };
  }
  return { published, draft: structuredClone(published), base: structuredClone(published) };
}

function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}

// Reapply only locally changed entries, keeping independent edits from another tab.
function mergeMap(base, desired, current) {
  const result = { ...current };
  for (const key of new Set([...Object.keys(base), ...Object.keys(desired)])) {
    if (same(base[key], desired[key])) continue;
    if (!Object.hasOwn(desired, key)) delete result[key];
    else result[key] = desired[key];
  }
  return result;
}

function positionsAt(edition, no, width) {
  const scope = 'project/' + no;
  const items = editorItems(applyEdition(editingArchive, edition), scope);
  const boxes = layoutForView(items, width, scope, 13);
  return Object.fromEntries(items.map((item, i) => [item.id, {
    x: boxes[i].x / width, y: boxes[i].y / width
  }]));
}

function rebase(base, desired, current) {
  const byId = uploads => Object.fromEntries(uploads.map(item => [item.id, item]));
  const baseline = byId(base.uploads), local = byId(desired.uploads), remote = byId(current.uploads);
  const merged = mergeMap(baseline, local, remote);
  for (const id of Object.keys(merged)) {
    if (!baseline[id] || !local[id]) continue;
    if (remote[id]) merged[id] = mergeMap(baseline[id], local[id], remote[id]);
    else delete merged[id]; // A stale caption edit cannot restore a removed upload.
  }
  const uploads = Object.values(merged);
  const projects = {};
  for (const no of new Set([...Object.keys(base.projects), ...Object.keys(desired.projects), ...Object.keys(current.projects)])) {
    const prior = base.projects[no] || {}, edit = desired.projects[no] || {}, latest = current.projects[no] || {};
    const before = new Set(prior.deleted), after = new Set(edit.deleted), deleted = new Set(latest.deleted);
    for (const id of before) if (!after.has(id)) deleted.delete(id);
    for (const id of after) if (!before.has(id)) deleted.add(id);
    const name = editingArchive?.projects.find(p => p.no === no)?.name;
    const members = new Set(editingArchive?.items.filter(item => item.project === name).map(item => item.id));
    for (const id of [...deleted]) if (editingArchive && !members.has(id)) deleted.delete(id);
    for (const item of uploads) if (item.project === name) members.add(item.id);
    const visible = id => !deleted.has(id) && (editingArchive ? members.has(id) : !uploadId.test(id) || !!merged[id]);
    // Removing an item alone should preserve another editor's order for the survivors.
    const oldOrder = (prior.order || []).filter(visible), editedOrder = (edit.order || []).filter(visible);
    let order = same(oldOrder, editedOrder) ? (latest.order || []).filter(visible) : editedOrder;
    const widths = mergeMap(prior.widths || {}, edit.widths || {}, latest.widths || {});
    let positions = mergeMap(prior.positions || {}, edit.positions || {}, latest.positions || {});
    let positionWidth = prior.positionWidth === edit.positionWidth ? latest.positionWidth : edit.positionWidth;
    if (editingArchive && edit.positions && latest.positions &&
        !same(prior.positions, edit.positions) && !same(prior.positions, latest.positions) &&
        (prior.positionWidth !== edit.positionWidth || edit.positionWidth !== latest.positionWidth)) {
      // Two tabs can start from an automatic layout, or edit at different widths.
      // Compare both renderings on the author's canvas to identify what actually moved.
      positionWidth = edit.positionWidth;
      positions = mergeMap(positionsAt(base, no, positionWidth), edit.positions,
        positionsAt(current, no, positionWidth));
    }
    for (const id of Object.keys(widths)) if (!visible(id)) delete widths[id];
    for (const id of Object.keys(positions)) if (!visible(id)) delete positions[id];
    if (Object.keys(positions).length) {
      order = positionOrder(new Set([...order, ...Object.keys(positions)]), positions);
      projects[no] = {order, widths, positions, positionWidth: positionWidth || latest.positionWidth || edit.positionWidth};
    } else if (order.length || Object.keys(widths).length || deleted.size) projects[no] = {order, widths};
    if (deleted.size) projects[no].deleted = [...deleted];
  }
  return {version: 2, projects, uploads};
}

function failure(response) {
  if (response.status === 413) return new Error('이미지가 저장 가능한 크기를 초과했습니다.');
  return new Error('공개 저장에 실패했습니다 (HTTP ' + response.status + '). 다시 저장해 주세요.');
}

async function sendMedia(item) {
  if (!uploadId.test(item.id)) throw new Error('도판 식별자를 확인할 수 없습니다.');
  const record = await storedImage(item.id).catch(() => undefined);
  if (!record) {
    // Undo can restore a previously published upload after its local blobs were released.
    const uploaded = await Promise.all([item.src, item.thumb].map(path => fetch(mediaUrl(path), {method:'HEAD'})));
    if (uploaded.every(response => response.ok)) return;
    throw new Error((item.filename || item.id) + ' 원본을 현재 기기에서 찾을 수 없습니다.');
  }
  for (const [path, blob] of [[item.src, record.full], [item.thumb, record.small]]) {
    const response = await fetch(mediaUrl(path), {
      method: 'PUT', headers: {'X-Portfolio-Editor': '1', 'Content-Type': blob.type},
      body: blob, credentials: 'omit', redirect: 'error'
    });
    if (!response.ok) throw failure(response);
  }
}

function mediaUrl(path) {
  return API_BASE + '/media/' + encodeURIComponent(path.split('/').pop());
}

export async function publishEdition(doc, base, onProgress = () => {}) {
  let edition = doc, baseline = base;
  const existing = new Set(base.uploads.map(item => item.id));
  const pending = doc.uploads.filter(item => !existing.has(item.id));
  for (let i = 0; i < pending.length; i++) {
    onProgress('이미지 올리는 중 ' + (i + 1) + ' / ' + pending.length);
    await sendMedia(pending[i]);
  }
  onProgress('공개 배치 저장 중…');
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(API_BASE + '/publish', {
      method: 'POST', headers: {'X-Portfolio-Editor': '1', 'Content-Type': 'application/json'},
      body: JSON.stringify({edition, base: baseline}), credentials: 'omit', redirect: 'error'
    });
    if (response.ok) {
      const {revision} = await response.json();
      cacheEdition(edition);
      try { localStorage.setItem(publishedKey, JSON.stringify([Date.now(), revision])); } catch { /* Other readers fetch directly. */ }
      try { await releaseUploaded(pending); } catch { /* A failed local cleanup does not undo a published edition. */ }
      return edition;
    }
    if (response.status !== 409) throw failure(response);
    if (attempt === 0) {
      const conflict = await response.json();
      const current = conflict.current || conflict.edition;
      if (current?.version !== 2) break;
      edition = rebase(baseline, edition, current);
      baseline = current;
    }
  }
  throw new Error('다른 편집에서 배치가 변경되었습니다. 다시 저장해 주세요.');
}
