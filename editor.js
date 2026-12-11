import { editorItems, layoutForView, fractionFromWidth, widthFromFraction, nearestFreeBox, resizeFreeBox, numberWidth } from './edition-layout.js?v=9';
import { applyEdition, clearDraft, loadEdition, platePreview, saveDraft, stageImage } from './edition-store.js?v=10';
import { initPublisher } from './editor-publish.js?v=10';

const byId = id => document.getElementById(id);
const scopeControl = byId('scope');
const plateControl = byId('plate-choice');
const deleteControl = byId('delete-plate');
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
let zoom = 1, gesture = null, sliderEdit = null, dragFrame = 0, stageHeight = 0;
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
  previous.push({ selected, settings: draft.projects[projectNo], uploads: draft.uploads.filter(item => item.project === name) });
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
  const { settings, uploads, selected: previousSelection } = history().pop();
  const restoringPlate = previousSelection && orderOf(previousSelection) < 0;
  const projects = { ...draft.projects };
  if (settings) projects[projectNo] = settings;
  else delete projects[projectNo];
  draft = { ...draft, projects, uploads: [...draft.uploads.filter(item => item.project !== currentProject().name), ...uploads] };
  selected = previousSelection;
  persist();
  render();
  if (restoringPlate && selected) nodes[orderOf(selected)].querySelector('.move').focus();
}

function fitStage() {
  if (!archive || !projectNo) return;
  const css = getComputedStyle(scrollArea);
  const available = Math.max(1, scrollArea.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight));
  zoom = Math.min(1, available / stageWidth());
  const bottom = boxes.reduce((highest, box) => Math.max(highest, box.bottom), 0);
  const height = Math.max(400, bottom + 100, (scrollArea.clientHeight - 48) / zoom);
  stage.style.width = stageWidth() + 'px';
  stage.style.transform = `scale(${zoom})`;
  stage.style.setProperty('--hit', 30 / zoom + 'px');
  stage.style.setProperty('--stroke', 1.5 / zoom + 'px');
  wrap.style.width = stageWidth() * zoom + 'px';
  setStageHeight(height);
}
function setStageHeight(height) {
  stageHeight = height;
  stage.style.height = height + 'px';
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
  deleteControl.disabled = index < 0;
  deleteControl.setAttribute('aria-label', index < 0 ? '도판 삭제' : items[index].number + ' 도판 삭제');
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
  image.style.aspectRatio = item.width + ' / ' + item.height;
  image.draggable = false;
  image.decoding = 'async';
  image.loading = 'lazy';
  image.src = platePreview(item);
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
  const previousNodes = new Map(nodes.map(node => [node.dataset.id, node]));
  items = editorItems(applyEdition(archive, draft), scope());
  boxes = layoutForView(items, stageWidth(), scope(), labelHeight);
  nodes = items.map(item => {
    const existing = previousNodes.get(item.id);
    if (!existing) return makePlate(item);
    previousNodes.delete(item.id);
    const src = platePreview(item);
    const image = existing.querySelector('img');
    if (image.getAttribute('src') !== src) image.src = src;
    existing.querySelector('.plate-code').textContent = item.number;
    existing.querySelector('.move').setAttribute('aria-label', [item.number, itemName(item)].filter(Boolean).join(' '));
    existing.querySelector('.handle').setAttribute('aria-label', item.number + ' 크기 조절');
    return existing;
  });
  for (const old of previousNodes.values()) old.remove();
  let next = stage.firstElementChild;
  for (const node of nodes) {
    if (node === next) next = next.nextElementSibling;
    else stage.insertBefore(node, next);
  }
  boxes.forEach((_, i) => paint(i));
  plateControl.replaceChildren(new Option('도판을 선택하세요', ''), ...items.map(item => new Option([item.number, itemName(item)].join(' '), item.id)));
  plateControl.disabled = !items.length;
  scopeControl.value = projectNo;
  byId('view-title').textContent = scopeControl.selectedOptions[0].textContent;
  byId('view-size').textContent = items.length + '점';
  byId('undo').disabled = !history().length;
  const settings = draft.projects[projectNo];
  byId('reset-view').disabled = !(settings?.order?.length || Object.keys(settings?.widths || {}).length || Object.keys(settings?.positions || {}).length);
  previewURL();
  fitStage();
  select(selected);
  if (focusId && orderOf(focusId) >= 0) nodes[orderOf(focusId)].querySelector('.move').focus({ preventScroll: true });
}

function pointOnStage(x, y) {
  const rect = stage.getBoundingClientRect();
  return { x: (x - rect.left) / zoom, y: (y - rect.top) / zoom };
}
function bounds(item, x, y, width) {
  const w = clamp(width, 1, stageWidth());
  const labelWidth = numberWidth(item.number, item.mediaType, labelHeight);
  const footprint = Math.max(w, labelWidth);
  const left = clamp(x, 0, stageWidth() - footprint);
  const h = Math.ceil(w * item.height / item.width) + labelHeight;
  const top = Math.max(0, y);
  return { x: left, y: top, w, h, labelWidth, right: left + footprint, bottom: top + h };
}
// A complete snapshot keeps neighbouring plates still even on the first free move.
function placement(layout = boxes, keys = ids()) {
  const width = stageWidth();
  const positions = {}, order = [...keys];
  layout.forEach((box, i) => {
    positions[keys[i]] = { x: box.x / width, y: box.y / width };
  });
  order.sort((a, b) => positions[a].y - positions[b].y || positions[a].x - positions[b].x);
  return { positionWidth: width, positions, order };
}

function deletePlate(id) {
  if (busy || gesture || !id) return;
  finishSlider(true);
  const index = orderOf(id);
  if (index < 0) return;
  select(id);
  remember();

  const settings = draft.projects[projectNo] || {};
  const widths = { ...settings.widths };
  delete widths[id];
  const remaining = ids().filter(key => key !== id);
  const layout = remaining.length ? placement(otherBoxes(index), remaining) : { order: [] };
  const isUpload = draft.uploads.some(item => item.id === id);
  const deleted = isUpload ? settings.deleted : [...new Set([...(settings.deleted || []), id])];
  const next = { ...layout, widths };
  if (deleted?.length) next.deleted = deleted;
  draft = { ...draft,
    projects: { ...draft.projects, [projectNo]: next },
    uploads: isUpload ? draft.uploads.filter(item => item.id !== id) : draft.uploads };
  selected = '';
  persist();
  render();
  scrollArea.focus({ preventScroll: true });
}
function updateDragNumbers(index) {
  const box = boxes[index];
  const { y, x } = box;
  let rank = 0;
  boxes.forEach((other, i) => {
    if (i === index) return;
    const { y: otherY, x: otherX } = other;
    if (otherY < y || (otherY === y && (otherX < x || (otherX === x && i < index)))) rank++;
  });
  if (rank === gesture.rank) return;
  gesture.rank = rank;
  const order = ids();
  order.splice(rank, 0, order.splice(index, 1)[0]);
  order.forEach((id, i) => {
    const code = nodes[orderOf(id)].querySelector('.plate-code');
    const number = plateNumber(i);
    if (code.textContent !== number) code.textContent = number;
  });
  orderControl.value = rank + 1;
}
function otherBoxes(index) { return boxes.filter((_, i) => i !== index); }
function resizePlate(i, desiredWidth, origin, obstacles) {
  const ratio = items[i].height / items[i].width;
  boxes[i] = resizeFreeBox(origin, desiredWidth, ratio, labelHeight, obstacles, stageWidth());
  paint(i);
  showWidth(fractionFromWidth(boxes[i].w, stageWidth()));
}
function saveWidth(i, initialWidth) {
  if (boxes[i].w === initialWidth) { render(); return; }
  const previous = draft.projects[projectNo]?.widths || {};
  const width = fractionFromWidth(boxes[i].w, stageWidth());
  changeProject({ ...placement(), widths: { ...previous, [items[i].id]: width } });
}
function setOrderAt(id, index) {
  const before = orderOf(id);
  const target = clamp(index, 0, items.length - 1);
  if (before < 0 || before === target) return;
  const order = ids();
  order.splice(before, 1);
  order.splice(target, 0, id);
  if (draft.projects[projectNo]?.positions) {
    // Work sizes travel with the works. Recheck the footprints at their new slots.
    const width = stageWidth();
    const reordered = order.map((key, i) => ({
      ...items[orderOf(key)], number: plateNumber(i),
      position: { x: boxes[i].x / width, y: boxes[i].y / width }
    }));
    const slots = layoutForView(reordered, width, scope(), labelHeight);
    changeProject(placement(slots, order));
  } else changeProject({ order });
  select(id, true);
}

stage.addEventListener('pointerdown', event => {
  if (busy || gesture || !event.isPrimary || event.button !== 0) return;
  const node = event.target.closest('.plate-item');
  if (!node) { select(''); return; }
  event.preventDefault();
  finishSlider(true);
  const i = orderOf(node.dataset.id);
  if (i < 0) return;
  select(items[i].id);
  node.querySelector('.move').focus({ preventScroll: true });
  const point = pointOnStage(event.clientX, event.clientY);
  gesture = { id: event.pointerId, i, resize: !!event.target.closest('.handle'), before: boxes[i], obstacles: otherBoxes(i),
    rank: i, point, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moved: false };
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
    resizePlate(i, width, before, gesture.obstacles);
  } else {
    const wanted = bounds(items[i], before.x + dx, before.y + dy, before.w);
    const box = nearestFreeBox(wanted, gesture.obstacles, stageWidth(), boxes[i]);
    boxes[i] = box;
    nodes[i].style.transform = `translate3d(${box.x - before.x}px,${box.y - before.y}px,0)`;
    updateDragNumbers(i);
  }
  if (boxes[i].bottom + 100 > stageHeight) setStageHeight(boxes[i].bottom + 100);
}
function dragTick(time) {
  dragFrame = 0;
  if (!gesture?.moved) return;
  const rect = scrollArea.getBoundingClientRect();
  const edge = Math.min(52, rect.height / 6);
  const speed = Math.max(0, gesture.y - rect.bottom + edge) - Math.max(0, rect.top + edge - gesture.y);
  const elapsed = Math.min(40, time - (gesture.lastFrame ?? time - 16.7));
  gesture.lastFrame = time;
  const old = scrollArea.scrollTop;
  if (speed) scrollArea.scrollTop += clamp(speed * .31, -26, 26) * elapsed / 16.7;
  dragToPointer();
  if (speed && (scrollArea.scrollTop !== old || (speed > 0 && scrollArea.scrollTop + scrollArea.clientHeight < scrollArea.scrollHeight))) requestDragFrame();
}
function requestDragFrame() {
  if (!dragFrame && gesture?.moved) dragFrame = requestAnimationFrame(dragTick);
}
function move(event) {
  if (gesture?.id !== event.pointerId) return;
  gesture.x = event.clientX;
  gesture.y = event.clientY;
  if (!gesture.moved && Math.hypot(gesture.x - gesture.startX, gesture.y - gesture.startY) < 3) return;
  if (!gesture.moved) nodes[gesture.i].classList.add('dragging');
  gesture.moved = true;
  requestDragFrame();
}
function finish(commit) {
  if (!gesture) return;
  const { id, i, resize, moved, before } = gesture;
  cancelAnimationFrame(dragFrame);
  dragFrame = 0;
  if (moved && commit) dragToPointer();
  gesture = null;
  if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
  nodes[i].classList.remove('dragging');
  nodes[i].style.transform = '';
  if (!moved) return;
  if (!commit) { render(); return; }
  if (resize) saveWidth(i, before.w);
  else if (boxes[i].x !== before.x || boxes[i].y !== before.y) changeProject(placement());
  else render();
}
scrollArea.addEventListener('scroll', requestDragFrame, {passive: true});
stage.addEventListener('pointermove', move);
stage.addEventListener('pointerup', event => { if (event.pointerId === gesture?.id) { move(event); finish(true); } });
for (const name of ['lostpointercapture', 'pointercancel']) {
  stage.addEventListener(name, event => { if (event.pointerId === gesture?.id) finish(false); });
}
window.addEventListener('blur', () => finish(false));

slider.addEventListener('input', () => {
  if (!selected || busy || gesture) return;
  const i = orderOf(selected);
  sliderEdit ??= { id: selected, before: boxes[i], obstacles: otherBoxes(i) };
  resizePlate(i, widthFromFraction(slider.valueAsNumber / 100, stageWidth()), sliderEdit.before, sliderEdit.obstacles);
  fitStage();
});
function finishSlider(commit) {
  if (!sliderEdit) return;
  const { id, before } = sliderEdit;
  sliderEdit = null;
  if (commit) saveWidth(orderOf(id), before.w);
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
  if (busy || gesture || !node) return;
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault();
    if (!event.repeat) deletePlate(node.dataset.id);
    return;
  }
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const id = node.dataset.id;
  const delta = ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1;
  if (event.target.classList.contains('handle')) {
    const i = orderOf(id), before = boxes[i];
    const fraction = clamp(fractionFromWidth(before.w, stageWidth()) + delta * .01, .01, 1);
    resizePlate(i, widthFromFraction(fraction, stageWidth()), before, otherBoxes(i));
    saveWidth(i, before.w);
    nodes[orderOf(id)].querySelector('.handle').focus();
  } else setOrderAt(id, orderOf(id) + delta);
});
deleteControl.addEventListener('click', () => deletePlate(selected));
byId('undo').addEventListener('click', undo);
byId('reset-view').addEventListener('click', () => {
  if (busy || gesture || !draft.projects[projectNo]) return;
  finishSlider(true);
  remember();
  const projects = { ...draft.projects };
  const deleted = projects[projectNo].deleted;
  if (deleted?.length) projects[projectNo] = { order: [], widths: {}, deleted };
  else delete projects[projectNo];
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
  const failed = [], uploads = [];
  setBusy(true);
  try {
    for (const [i, file] of files.entries()) {
      message(`파일 읽는 중 ${i + 1} / ${files.length}`);
      try { uploads.push(await stageImage(file, currentProject().name)); }
      catch (error) { failed.push(file.name + ' (' + (error.message || '읽기 실패') + ')'); }
    }
    if (uploads.length) {
      const width = stageWidth();
      const keys = ids(), layout = [...boxes];
      const start = dropPoint || { x: width * .05, y: boxes.length ? Math.max(...boxes.map(b => b.bottom)) + 18 : 12 };
      let y = start.y;
      for (const [index, item] of uploads.entries()) {
        const [size] = layoutForView([item], width, scope(), labelHeight);
        const mediaType = /\.(mp4|webm)$/i.test(item.src) ? 'video/' : '';
        const target = bounds({ ...item, number: plateNumber(keys.length), mediaType }, start.x, y, size.w);
        const box = nearestFreeBox(target, layout, width, target, index ? layout.at(-1) : null);
        keys.push(item.id);
        layout.push(box);
        y = box.bottom + 12;
      }
      changeProject(placement(layout, keys), uploads);
      select(uploads[0].id, !dropPoint);
    }
    if (failed.length) message('추가 실패 · ' + failed.join(', '), true);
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
  const response = await fetch('archive.json?v=16', { cache: 'no-cache' });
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
