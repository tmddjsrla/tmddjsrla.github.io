import { editorItems, layoutForView, fractionFromWidth, widthFromFraction } from './edition-layout.js?v=6';
import { applyEdition, clearDraft, loadEdition, saveDraft, stageImage } from './edition-store.js?v=4';
import { initPublisher } from './editor-publish.js?v=4';

const byId = id => document.getElementById(id);
const scopeControl = byId('scope');
const plateControl = byId('plate-choice');
const slider = byId('width-slider');
const orderControl = byId('order-position');
const scrollArea = byId('scroll-area');
const stage = byId('stage');
const wrap = byId('stage-wrap');
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const narrow = matchMedia('(max-width: 740px)');
const labelHeight = 13;
const histories = new Map();
let archive, draft, base, projectNo;
let device = narrow.matches ? 'mobile' : 'desktop';
let items = [], nodes = [], boxes = [], selected = '';
let zoom = 1, gesture = null, sliderEdit = null, scrollFrame = 0;
let busy = false, atRisk = false;
const scope = () => 'project/' + projectNo;
const stageWidth = () => device === 'mobile' ? 360 : 1180;
const ids = () => items.map(item => item.id);
const currentProject = () => archive.projects.find(project => project.no === projectNo);
const plateNumber = index => projectNo + '.' + String(index + 1).padStart(2, '0');
const itemName = item => item.title || item.filename || '';
const orderOf = id => items.findIndex(item => item.id === id);

function message(text, error = false) {
  byId('save-state').textContent = text;
  byId('save-state').dataset.error = String(error);
}
function setBusy(value) {
  busy = value;
  byId('workspace').inert = value;
  byId('publish-open').disabled = value;
}
function persist() {
  const same = JSON.stringify(draft) === JSON.stringify(base);
  atRisk = !(same ? clearDraft() : saveDraft(draft, base));
  if (atRisk) message('초안을 이 기기에 보관할 수 없어요. 창을 닫기 전에 저장하세요.', true);
  else message(same ? '공개 배치와 같음' : '편집 중 · 저장하면 공개됩니다');
}

// Keep history per project, including its newly dropped files. Other projects' edits survive undo.
function history() {
  if (!histories.has(projectNo)) histories.set(projectNo, []);
  return histories.get(projectNo);
}
function remember() {
  const name = currentProject().name;
  const previous = history();
  previous.push({ settings: draft.projects[projectNo], uploads: draft.uploads.filter(item => item.project === name) });
  if (previous.length > 45) previous.shift();
}
function changeProject(settings, newUploads = [], recordHistory = true) {
  if (recordHistory) remember();
  draft = { ...draft,
    projects: { ...draft.projects, [projectNo]: { order: [], widths: {}, ...draft.projects[projectNo], ...settings } },
    uploads: newUploads.length ? [...draft.uploads, ...newUploads] : draft.uploads };
  persist();
  render();
}
function undo() {
  if (busy || gesture || !history().length) return;
  finishSlider(false);
  const { settings, uploads } = history().pop();
  const projects = { ...draft.projects };
  if (settings) projects[projectNo] = settings;
  else delete projects[projectNo];
  draft = { ...draft, projects, uploads: [...draft.uploads.filter(item => item.project !== currentProject().name), ...uploads] };
  persist();
  render();
}

function fitStage() {
  if (!archive || !projectNo) return;
  const css = getComputedStyle(scrollArea);
  const available = Math.max(1, scrollArea.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight));
  zoom = Math.min(1, available / stageWidth());
  const bottom = boxes.reduce((highest, box) => Math.max(highest, box.bottom), 0);
  const height = Math.max(400, bottom + 100, (scrollArea.clientHeight - 48) / zoom);
  stage.style.width = stageWidth() + 'px';
  stage.style.height = height + 'px';
  stage.style.transform = `scale(${zoom})`;
  stage.style.setProperty('--hit', 30 / zoom + 'px');
  stage.style.setProperty('--stroke', 1.5 / zoom + 'px');
  wrap.style.width = stageWidth() * zoom + 'px';
  wrap.style.height = height * zoom + 'px';
}
function paint(index) {
  const node = nodes[index], box = boxes[index];
  node.style.left = box.x + 'px';
  node.style.top = box.y + 'px';
  node.style.width = box.w + 'px';
}
function select(id, reveal = false) {
  const index = orderOf(id);
  selected = index < 0 ? '' : id;
  plateControl.value = selected;
  nodes.forEach((node, i) => {
    const active = i === index;
    node.classList.toggle('is-selected', active);
    node.querySelector('.move').setAttribute('aria-pressed', String(active));
    node.querySelector('.handle').hidden = !active;
  });
  byId('fields').disabled = index < 0;
  orderControl.max = items.length;
  orderControl.value = index < 0 ? '' : index + 1;
  if (index < 0) { byId('width-value').textContent = ''; return; }
  const fraction = draft.projects[projectNo]?.widths?.[id] ?? fractionFromWidth(boxes[index].w, stageWidth());
  showWidth(fraction);
  if (reveal) nodes[index].scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function showWidth(fraction) {
  slider.value = fraction * 100;
  byId('width-value').value = Number(Number(slider.value).toFixed(1)) + '%';
}
function makePlate(item) {
  const node = document.createElement('div');
  node.className = 'plate-item';
  node.dataset.id = item.id;
  const move = document.createElement('button');
  move.className = 'move';
  move.type = 'button';
  move.setAttribute('aria-label', [item.number, itemName(item)].filter(Boolean).join(' '));
  move.addEventListener('click', () => select(item.id));
  const image = new Image(item.width, item.height);
  image.alt = '';
  image.draggable = false;
  image.decoding = 'async';
  image.loading = 'lazy';
  image.src = item.thumb || item.src;
  const code = document.createElement('span');
  code.className = 'plate-code';
  code.textContent = item.number;
  move.append(image, code);
  const handle = document.createElement('button');
  handle.className = 'handle';
  handle.type = 'button';
  handle.hidden = true;
  handle.title = '크기 조절';
  handle.setAttribute('aria-label', item.number + ' 크기 조절');
  handle.addEventListener('click', event => {
    if (!event.detail) { document.querySelector('.inspector').open = true; slider.focus(); }
  });
  node.append(move, handle);
  return node;
}
function previewURL() {
  byId('preview').href = `./editor-preview.html?width=${stageWidth()}#${scope()}`;
}
function render() {
  const focusId = document.activeElement?.closest('.plate-item')?.dataset.id;
  items = editorItems(applyEdition(archive, draft), scope());
  boxes = layoutForView(items, stageWidth(), scope(), labelHeight);
  nodes = items.map(makePlate);
  stage.replaceChildren(...nodes);
  boxes.forEach((_, i) => paint(i));
  plateControl.replaceChildren(new Option('도판을 선택하세요', ''), ...items.map(item => new Option([item.number, itemName(item)].join(' '), item.id)));
  plateControl.disabled = !items.length;
  scopeControl.value = projectNo;
  byId('view-title').textContent = scopeControl.selectedOptions[0].textContent;
  byId('view-size').textContent = items.length + '점';
  byId('undo').disabled = !history().length;
  byId('reset-view').disabled = !draft.projects[projectNo];
  previewURL();
  fitStage();
  select(selected);
  if (focusId && orderOf(focusId) >= 0) nodes[orderOf(focusId)].querySelector('.move').focus({ preventScroll: true });
}

function pointOnStage(x, y) {
  const rect = stage.getBoundingClientRect();
  return { x: (x - rect.left) / zoom, y: (y - rect.top) / zoom };
}
function nearestRow(y, skip = -1) {
  let distance = 5 / zoom, result = y;
  boxes.forEach((box, i) => {
    const gap = Math.abs(box.y - y);
    if (i !== skip && gap <= distance) { distance = gap; result = box.y; }
  });
  return result;
}
function bounds(i, x, y, width) {
  const w = clamp(width, 1, stageWidth());
  const left = clamp(x, 0, stageWidth() - w);
  const h = Math.ceil(w * items[i].height / items[i].width) + labelHeight;
  const top = Math.max(0, y);
  return { x: left, y: top, w, h, right: left + w, bottom: top + h };
}
function readingOrder() {
  return items.map((item, i) => ({ id: item.id, ...boxes[i] }))
    .sort((a, b) => a.y - b.y || a.x - b.x).map(entry => entry.id);
}
function numberDrag() {
  const order = readingOrder();
  const numbers = new Map(order.map((id, i) => [id, i]));
  items.forEach((item, i) => { nodes[i].querySelector('.plate-code').textContent = plateNumber(numbers.get(item.id)); });
  orderControl.value = numbers.get(selected) + 1;
}
function saveWidth(id, value) {
  const previous = draft.projects[projectNo]?.widths || {};
  const width = Math.round(clamp(value, .01, 1) * 10000) / 10000;
  if (width !== previous[id]) changeProject({ widths: { ...previous, [id]: width } });
  else render();
}
function setOrderAt(id, index) {
  const before = orderOf(id);
  const target = clamp(index, 0, items.length - 1);
  if (before < 0 || before === target) return;
  const order = ids();
  order.splice(before, 1);
  order.splice(target, 0, id);
  changeProject({ order });
  select(id, true);
}

stage.addEventListener('pointerdown', event => {
  if (busy || gesture || !event.isPrimary || event.button !== 0) return;
  const node = event.target.closest('.plate-item');
  if (!node) { select(''); return; }
  const i = orderOf(node.dataset.id);
  if (i < 0) return;
  event.preventDefault();
  finishSlider(true);
  select(items[i].id);
  node.querySelector('.move').focus({ preventScroll: true });
  const point = pointOnStage(event.clientX, event.clientY);
  gesture = { id: event.pointerId, i, resize: !!event.target.closest('.handle'), before: boxes[i],
    point, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moved: false };
  // A stable capture target keeps the gesture alive when the cursor leaves a small drawing or its handle.
  stage.setPointerCapture(event.pointerId);
});
function dragToPointer() {
  const { i, before, point, resize, x, y } = gesture;
  const at = pointOnStage(x, y);
  const dx = at.x - point.x, dy = at.y - point.y;
  if (resize) {
    const ratio = items[i].height / items[i].width;
    const amount = (dx + dy * ratio) / (1 + ratio * ratio);
    const width = clamp(before.w + amount, widthFromFraction(.01, stageWidth()), stageWidth());
    boxes[i] = bounds(i, before.x, before.y, width);
    showWidth(fractionFromWidth(width, stageWidth()));
  } else {
    boxes[i] = bounds(i, before.x + dx, nearestRow(before.y + dy, i), before.w);
    numberDrag();
  }
  paint(i);
  fitStage();
}
function autoScroll() {
  scrollFrame = 0;
  if (!gesture?.moved) return;
  const rect = scrollArea.getBoundingClientRect();
  const edge = Math.min(52, rect.height / 6);
  const speed = Math.max(0, gesture.y - rect.bottom + edge) - Math.max(0, rect.top + edge - gesture.y);
  if (!speed) return;
  const old = scrollArea.scrollTop;
  scrollArea.scrollTop += clamp(speed * .31, -26, 26);
  if (old !== scrollArea.scrollTop) { dragToPointer(); scrollFrame = requestAnimationFrame(autoScroll); }
}
function move(event) {
  if (gesture?.id !== event.pointerId) return;
  gesture.x = event.clientX;
  gesture.y = event.clientY;
  if (!gesture.moved && Math.hypot(gesture.x - gesture.startX, gesture.y - gesture.startY) < 3) return;
  gesture.moved = true;
  nodes[gesture.i].classList.add('dragging');
  dragToPointer();
  if (!scrollFrame) scrollFrame = requestAnimationFrame(autoScroll);
}
function finish(commit) {
  if (!gesture) return;
  const { id, i, resize, moved } = gesture;
  gesture = null;
  if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
  cancelAnimationFrame(scrollFrame);
  scrollFrame = 0;
  nodes[i].classList.remove('dragging');
  if (!moved) return;
  if (commit && resize) { saveWidth(items[i].id, fractionFromWidth(boxes[i].w, stageWidth())); return; }
  if (commit) {
    const order = readingOrder();
    if (order.some((id, index) => id !== items[index].id)) { changeProject({ order }); return; }
  }
  render();
}
stage.addEventListener('pointermove', move);
stage.addEventListener('pointerup', event => { if (event.pointerId === gesture?.id) { move(event); finish(true); } });
for (const name of ['lostpointercapture', 'pointercancel']) {
  stage.addEventListener(name, event => { if (event.pointerId === gesture?.id) finish(false); });
}
window.addEventListener('blur', () => finish(false));

slider.addEventListener('input', () => {
  if (!selected || busy || gesture) return;
  const i = orderOf(selected);
  sliderEdit = { id: selected, fraction: slider.valueAsNumber / 100 };
  boxes[i] = bounds(i, boxes[i].x, boxes[i].y, widthFromFraction(sliderEdit.fraction, stageWidth()));
  paint(i);
  showWidth(sliderEdit.fraction);
  fitStage();
});
function finishSlider(commit) {
  if (!sliderEdit) return;
  const { id, fraction } = sliderEdit;
  sliderEdit = null;
  if (commit) saveWidth(id, fraction);
  else render();
}
slider.addEventListener('change', () => finishSlider(true));
slider.addEventListener('blur', () => finishSlider(true));
orderControl.addEventListener('change', () => {
  const position = orderControl.valueAsNumber;
  if (selected && Number.isInteger(position)) setOrderAt(selected, position - 1);
  select(selected);
});
orderControl.addEventListener('keydown', event => { if (event.key === 'Enter') orderControl.blur(); });
stage.addEventListener('keydown', event => {
  const node = event.target.closest('.plate-item');
  if (busy || !node || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const id = node.dataset.id;
  const delta = ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1;
  if (event.target.classList.contains('handle')) {
    const fraction = fractionFromWidth(boxes[orderOf(id)].w, stageWidth());
    saveWidth(id, fraction + delta * .01);
    nodes[orderOf(id)].querySelector('.handle').focus();
  } else setOrderAt(id, orderOf(id) + delta);
});
byId('undo').addEventListener('click', undo);
byId('reset-view').addEventListener('click', () => {
  if (busy || gesture || !draft.projects[projectNo]) return;
  finishSlider(true);
  remember();
  const projects = { ...draft.projects };
  delete projects[projectNo];
  draft = { ...draft, projects };
  persist();
  render();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') { finish(false); finishSlider(false); return; }
  if (!busy && archive && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z'
    && !event.shiftKey && !event.target.closest('input,select,textarea')) { event.preventDefault(); undo(); }
});
plateControl.addEventListener('change', () => { finishSlider(true); select(plateControl.value, true); });
scopeControl.addEventListener('change', () => {
  const next = scopeControl.value;
  finish(false); finishSlider(true); selected = ''; projectNo = next;
  window.history.replaceState(null, '', '#' + scope());
  render(); scrollArea.scrollTop = 0;
});
byId('device-choice').addEventListener('change', event => {
  finish(false); finishSlider(true); device = event.target.value;
  render(); if (selected) select(selected, true); else scrollArea.scrollTop = 0;
});

async function addImages(files, dropPoint) {
  if (busy || !files.length || !projectNo) return;
  finish(false); finishSlider(true);
  const order = ids();
  // Compare against the same top edges used by a plate drag. Keep a multi-file drop together.
  let insertion = order.length;
  if (dropPoint) {
    const y = nearestRow(dropPoint.y);
    const next = boxes.findIndex(box => box.y > y || (box.y === y && box.x >= dropPoint.x));
    if (next >= 0) insertion = next;
  }
  const failed = [];
  let added = 0;
  setBusy(true);
  try {
    for (const [i, file] of files.entries()) {
      message(`이미지 읽는 중 ${i + 1} / ${files.length}`);
      let item;
      try { item = await stageImage(file, currentProject().name); }
      catch { failed.push(file.name); continue; }
      const first = added === 0;
      order.splice(insertion + added, 0, item.id);
      if (first) selected = item.id;
      changeProject({ order: [...order] }, [item], first);
      if (first) select(selected, true);
      added++;
    }
    if (failed.length) message(`추가 실패 · ${failed.join(', ')}. 파일 형식과 기기 저장 공간을 확인하세요.`, true);
  } finally { setBusy(false); }
}
const filesInput = byId('file-choice');
byId('add-images').addEventListener('click', () => filesInput.click());
filesInput.addEventListener('change', () => {
  const files = Array.from(filesInput.files);
  filesInput.value = '';
  void addImages(files);
});
const hasFiles = event => Array.from(event.dataTransfer?.types || []).includes('Files');
window.addEventListener('dragover', event => { if (hasFiles(event)) event.preventDefault(); });
window.addEventListener('drop', event => { if (hasFiles(event)) event.preventDefault(); });
scrollArea.addEventListener('dragover', event => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
  scrollArea.classList.toggle('is-over', !busy);
});
scrollArea.addEventListener('dragleave', event => {
  if (!scrollArea.contains(event.relatedTarget)) scrollArea.classList.remove('is-over');
});
scrollArea.addEventListener('drop', event => {
  scrollArea.classList.remove('is-over');
  if (!hasFiles(event)) return;
  event.preventDefault();
  void addImages(Array.from(event.dataTransfer.files), pointOnStage(event.clientX, event.clientY));
});
new ResizeObserver(fitStage).observe(scrollArea);
window.addEventListener('beforeunload', event => {
  if (busy || atRisk) { event.preventDefault(); event.returnValue = ''; }
});
async function start() {
  const response = await fetch('archive.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('Archive unavailable');
  archive = await response.json();
  const edition = await loadEdition(archive);
  draft = edition.draft;
  base = edition.base;
  for (const project of archive.projects) scopeControl.add(new Option(project.no + '  ' + project.name, project.no));
  const requested = location.hash.slice(1);
  projectNo = archive.projects.find(project => requested === 'project/' + project.no)?.no || archive.projects[0].no;
  scopeControl.disabled = false;
  byId('device-choice').disabled = false;
  byId('add-images').disabled = false;
  document.querySelector('input[name="device"][value="' + device + '"]').checked = true;
  if (narrow.matches) document.querySelector('.inspector').open = false;
  render();
  message(JSON.stringify(draft) === JSON.stringify(base) ? '공개 배치와 같음' : '이 기기의 편집을 이어갑니다');
  initPublisher({ getDraft: () => draft, getBase: () => base, onStatus: message, onBusy: setBusy,
    onSuccess: edition => {
      if (JSON.stringify(draft) !== JSON.stringify(edition)) histories.clear();
      base = structuredClone(edition);
      draft = structuredClone(edition);
      clearDraft(); atRisk = false;
      render();
    }
  });
  byId('publish-open').disabled = false;
}
start().catch(error => { message('도판을 불러오지 못했습니다. 새로고침하세요.', true); console.error(error); });
