import { editorItems, layoutForView, snapshotView } from './edition-layout.js?v=3';
import { clearDraft, loadEdition, saveDraft } from './edition-store.js';

const q = id => document.getElementById(id);
const scopeControl = q('scope');
const plateControl = q('plate-choice');
const scrollArea = q('scroll-area');
const stage = q('stage');
const wrap = q('stage-wrap');
const posX = q('pos-x'), posY = q('pos-y'), plateWidth = q('plate-width');
const widthSlider = q('width-slider');
const narrow = matchMedia('(max-width: 740px)');
const labelHeight = 9;
const widths = { desktop: 1180, mobile: 360 };
const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));
const referenceWidth = () => widths[device];
const copies = new Map();
let archive, draft, base, scope = 'images', device = narrow.matches ? 'mobile' : 'desktop';
let items = [], boxes = [], nodes = [], selected = -1;
let zoom = 1, drag = null, autoFrame = 0, unsaved = false;
let widthEdit = null;

function message(text, error = false) {
  q('save-state').textContent = text;
  q('save-state').dataset.error = String(error);
}

function signature(value) {
  return JSON.stringify(value, (_, entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    return Object.fromEntries(Object.keys(entry).sort().map(k => [k, entry[k]]));
  });
}

function persist() {
  try {
    const same = signature(draft) === signature(base);
    const saved = same ? clearDraft() : saveDraft(draft, base);
    if (!saved) throw new Error('Storage unavailable');
    unsaved = false;
    message(same ? '공개 배치와 같음' : '이 기기에 초안 저장됨');
  } catch {
    unsaved = true;
    message('초안 저장 실패 · 이 창을 열어 두세요.', true);
  }
}

function getHistory() {
  const key = scope + '/' + device;
  if (!copies.has(key)) copies.set(key, []);
  return copies.get(key);
}

function updateButtons() {
  q('undo').disabled = !getHistory().length;
  q('reset-view').disabled = !draft.views[scope]?.[device];
}

function setViewData(view) {
  const devices = { ...draft.views[scope] };
  if (view) devices[device] = view;
  else delete devices[device];
  const views = { ...draft.views };
  if (Object.keys(devices).length) views[scope] = devices;
  else delete views[scope];
  draft = { version: 1, views };
  updateButtons();
  persist();
}

function remember() {
  const changes = getHistory();
  changes.push(draft.views[scope]?.[device] || null);
  if (changes.length > 70) changes.shift();
}

function fitStage() {
  if (!archive) return;
  const css = getComputedStyle(scrollArea);
  const available = Math.max(1, scrollArea.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight));
  zoom = Math.min(1, available / referenceWidth());
  const bottom = boxes.reduce((max, box) => Math.max(max, box.bottom), 0);
  const height = Math.max(420, bottom + 140, (scrollArea.clientHeight - 40) / zoom);
  stage.style.width = referenceWidth() + 'px';
  stage.style.height = height + 'px';
  stage.style.transform = 'scale(' + zoom + ')';
  stage.style.setProperty('--hit', 30 / zoom + 'px');
  stage.style.setProperty('--stroke', 1.5 / zoom + 'px');
  wrap.style.width = referenceWidth() * zoom + 'px';
  wrap.style.height = height * zoom + 'px';
}

function paintBox(i) {
  const node = nodes[i], box = boxes[i];
  node.style.left = box.x + 'px';
  node.style.top = box.y + 'px';
  node.style.width = box.w + 'px';
}

function updateFields() {
  const box = boxes[selected];
  q('fields').disabled = !box;
  posX.value = box ? Math.round(box.x * 100) / 100 : '';
  posY.value = box ? Math.round(box.y * 100) / 100 : '';
  plateWidth.value = box ? Math.round(box.w * 100) / 100 : '';
  widthSlider.max = referenceWidth();
  widthSlider.value = box ? Math.round(box.w) : 1;
  widthSlider.setAttribute('aria-valuetext', widthSlider.value + ' px');
}

function select(i, reveal = false) {
  finishWidthEdit(true);
  if (selected >= 0 && selected !== i) {
    nodes[selected].classList.remove('is-selected');
    nodes[selected].querySelector('.move').setAttribute('aria-pressed', 'false');
    nodes[selected].querySelector('.handle').hidden = true;
  }
  selected = i;
  plateControl.value = i < 0 ? '' : items[i].id;
  q('selection-name').textContent = i < 0 ? '' :
    [items[i].title, scope === 'images' && items[i].project].filter(Boolean).join(' · ');
  if (i >= 0) {
    const node = nodes[i];
    node.classList.add('is-selected');
    node.querySelector('.move').setAttribute('aria-pressed', 'true');
    node.querySelector('.handle').hidden = false;
    if (reveal) node.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  updateFields();
}

function refreshLayout() {
  boxes = layoutForView(items, referenceWidth(), scope, device, draft, labelHeight);
  boxes.forEach((_, i) => paintBox(i));
  fitStage();
  updateFields();
  updateButtons();
}

function makePlate(item, i) {
  const node = document.createElement('div');
  node.className = 'plate-item';
  node.dataset.id = item.id;
  const move = document.createElement('button');
  move.className = 'move';
  move.type = 'button';
  move.setAttribute('aria-label', item.number + ' ' + item.title);
  move.setAttribute('aria-pressed', 'false');
  const img = new Image(item.width, item.height);
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  img.loading = i < 6 ? 'eager' : 'lazy';
  img.src = item.thumb || item.src;
  const number = document.createElement('span');
  number.className = 'plate-code';
  number.textContent = item.number;
  move.append(img, number);
  const handle = document.createElement('button');
  handle.className = 'handle';
  handle.type = 'button';
  handle.hidden = true;
  handle.title = '크기 조절';
  handle.setAttribute('aria-label', item.number + ' 크기 조절. 방향키로 너비를 조절하세요.');
  move.addEventListener('click', () => select(i));
  move.addEventListener('pointerdown', event => startGesture(event, i, false));
  handle.addEventListener('pointerdown', event => startGesture(event, i, true));
  handle.addEventListener('click', event => { if (!event.detail) { document.querySelector('.inspector').open = true; plateWidth.focus(); } });
  node.append(move, handle);
  return node;
}

function renderView() {
  finishGesture(false);
  select(-1);
  items = editorItems(archive, scope);
  nodes = items.map(makePlate);
  stage.replaceChildren(...nodes);
  plateControl.replaceChildren(new Option('도판 선택…', ''), ...items.map(item => new Option(item.number + '  ' + item.title, item.id)));
  plateControl.disabled = !items.length;
  scopeControl.value = scope;
  document.querySelector('input[name="device"][value="' + device + '"]').checked = true;
  q('view-title').textContent = scopeControl.selectedOptions[0].textContent;
  q('view-size').textContent = items.length + '점 · 기준 너비 ' + referenceWidth() + ' px';
  q('preview').href = './editor-preview.html?width=' + referenceWidth() + '#' + scope;
  refreshLayout();
  scrollArea.scrollTop = 0;
}

function constrained(item, x, y, w) {
  const width = referenceWidth();
  const safeW = clamp(w, 1, width);
  const safeX = clamp(x, 0, width - safeW);
  const safeY = Math.max(0, y);
  const h = Math.ceil(safeW * item.height / item.width) + labelHeight;
  return { x: safeX, y: safeY, w: safeW, h, right: safeX + safeW, bottom: safeY + h };
}

function changed(a, b) {
  return ['x','y','w'].some(k => Math.abs(a[k] - b[k]) > .001);
}

function commitBox(i, before, after) {
  if (!changed(before, after)) return;
  remember();
  boxes[i] = after;
  setViewData(snapshotView(items, boxes, referenceWidth()));
  refreshLayout();
}

function pointerOnStage(x, y) {
  const rect = stage.getBoundingClientRect();
  return { x: (x - rect.left) / zoom, y: (y - rect.top) / zoom };
}

function startGesture(event, i, resizing) {
  if (event.button !== 0 || !event.isPrimary || drag) return;
  // An unselected plate can be swiped to scroll. Tap it once to enable moving it.
  if (event.pointerType === 'touch' && !resizing && selected !== i) return;
  select(i);
  const control = event.currentTarget;
  const at = pointerOnStage(event.clientX, event.clientY);
  drag = { id: event.pointerId, i, resizing, control, at, before: boxes[i],
    clientX: event.clientX, clientY: event.clientY, startX: event.clientX, startY: event.clientY, moved: false };
  control.setPointerCapture(event.pointerId);
}

function moveGesture() {
  const { before, i } = drag;
  const at = pointerOnStage(drag.clientX, drag.clientY);
  const dx = at.x - drag.at.x, dy = at.y - drag.at.y;
  let next;
  if (drag.resizing) {
    // Project the pointer displacement onto the image diagonal to keep its aspect ratio.
    const slope = items[i].height / items[i].width;
    const added = (dx + dy * slope) / (1 + slope * slope);
    const w = clamp(before.w + added, 1, referenceWidth() - before.x);
    next = constrained(items[i], before.x, before.y, w);
  } else next = constrained(items[i], before.x + dx, before.y + dy, before.w);
  boxes[i] = next;
  paintBox(i);
  updateFields();
  fitStage();
}

function scrollWhileDragging() {
  autoFrame = 0;
  if (!drag?.moved) return;
  const rect = scrollArea.getBoundingClientRect();
  const distance = Math.min(56, rect.height / 6);
  const low = rect.top + distance - drag.clientY, high = drag.clientY - rect.bottom + distance;
  const speed = high > 0 ? high : low > 0 ? -low : 0;
  if (!speed) return;
  const before = scrollArea.scrollTop;
  scrollArea.scrollTop += clamp(speed * .28, -22, 22);
  if (scrollArea.scrollTop !== before) {
    moveGesture();
    autoFrame = requestAnimationFrame(scrollWhileDragging);
  }
}

function updateGesture(event) {
  if (!drag || event.pointerId !== drag.id) return;
  drag.clientX = event.clientX; drag.clientY = event.clientY;
  if (!drag.moved && Math.hypot(drag.clientX - drag.startX, drag.clientY - drag.startY) < 3) return;
  drag.moved = true;
  nodes[drag.i].classList.add('dragging');
  moveGesture();
  if (!autoFrame) autoFrame = requestAnimationFrame(scrollWhileDragging);
}
stage.addEventListener('pointermove', updateGesture);

function finishGesture(commit) {
  if (!drag) return;
  const { i, id, control, before, moved } = drag;
  drag = null;
  cancelAnimationFrame(autoFrame);
  autoFrame = 0;
  if (control.hasPointerCapture(id)) control.releasePointerCapture(id);
  nodes[i].classList.remove('dragging');
  if (moved && commit) commitBox(i, before, boxes[i]);
  if (moved && !commit) { boxes[i] = before; paintBox(i); updateFields(); fitStage(); }
}
stage.addEventListener('pointerup', event => {
  if (event.pointerId !== drag?.id) return;
  updateGesture(event);
  finishGesture(true);
});
stage.addEventListener('pointercancel', event => { if (event.pointerId === drag?.id) finishGesture(false); });
stage.addEventListener('lostpointercapture', event => { if (event.pointerId === drag?.id) finishGesture(false); });
stage.addEventListener('pointerdown', event => { if (event.target === stage) select(-1); });

function editGeometry() {
  if (selected < 0 || drag) return;
  const controls = [posX, posY, plateWidth];
  if (controls.some(input => !Number.isFinite(input.valueAsNumber) || !input.validity.valid)) {
    q('geometry').reportValidity();
    return;
  }
  const [x, y, w] = controls.map(input => input.valueAsNumber);
  const old = boxes[selected];
  const next = constrained(items[selected], x, y, Math.abs(old.w - w) < .01 ? old.w : w);
  commitBox(selected, old, next);
  updateFields();
}
function finishWidthEdit(commit) {
  if (!widthEdit) return;
  const { i, before } = widthEdit;
  widthEdit = null;
  if (commit) {
    commitBox(i, before, boxes[i]);
  } else {
    boxes[i] = before;
    paintBox(i);
    updateFields();
    fitStage();
  }
}

widthSlider.addEventListener('input', () => {
  if (selected < 0 || drag) return;
  if (!widthEdit) widthEdit = { i: selected, before: boxes[selected] };
  const { x, y } = widthEdit.before;
  boxes[selected] = constrained(items[selected], x, y, widthSlider.valueAsNumber);
  paintBox(selected);
  updateFields();
  fitStage();
});
widthSlider.addEventListener('change', () => finishWidthEdit(true));
widthSlider.addEventListener('blur', () => finishWidthEdit(true));
widthSlider.addEventListener('pointercancel', () => finishWidthEdit(false));
q('geometry').addEventListener('change', event => {
  if (event.target !== widthSlider) editGeometry();
});
q('geometry').addEventListener('submit', event => { event.preventDefault(); editGeometry(); });
q('geometry').addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); editGeometry(); }
});
plateControl.addEventListener('change', () => select(items.findIndex(item => item.id === plateControl.value), true));
scopeControl.addEventListener('change', () => { finishWidthEdit(true); finishGesture(false); scope = scopeControl.value; renderView(); });
q('device-choice').addEventListener('change', event => { finishWidthEdit(true); finishGesture(false); device = event.target.value; renderView(); });

function undo() {
  finishWidthEdit(true);
  if (!getHistory().length || drag) return;
  setViewData(getHistory().pop());
  refreshLayout();
}
q('undo').addEventListener('click', undo);
q('reset-view').addEventListener('click', () => {
  if (!draft.views[scope]?.[device] || drag) return;
  remember(); setViewData(null); refreshLayout();
});

document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]') || event.defaultPrevented) return;
  if (event.key === 'Escape' && widthEdit) { finishWidthEdit(false); return; }
  if (event.key === 'Escape' && drag) { finishGesture(false); return; }
  if (event.target !== widthSlider && event.target.closest('input, select, textarea, [contenteditable="true"]')) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey && draft) {
    event.preventDefault(); undo(); return;
  }
  const node = event.target.closest('.plate-item');
  if (!node || drag || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const i = nodes.indexOf(node);
  if (i < 0) return;
  select(i);
  const old = boxes[i], step = event.shiftKey ? 10 : 1;
  const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
  const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
  const width = clamp(old.w + dx + dy, 1, referenceWidth() - old.x);
  const next = event.target.classList.contains('handle')
    ? constrained(items[i], old.x, old.y, width) : constrained(items[i], old.x + dx, old.y + dy, old.w);
  commitBox(i, old, next);
});

new ResizeObserver(fitStage).observe(scrollArea);
window.addEventListener('beforeunload', event => {
  if (unsaved) { event.preventDefault(); event.returnValue = ''; }
});

async function start() {
  const [response, edition] = await Promise.all([fetch('archive.json', { cache: 'no-cache' }), loadEdition()]);
  if (!response.ok) throw new Error('Archive unavailable');
  archive = await response.json();
  draft = edition.draft;
  base = edition.base;
  for (const p of archive.projects) scopeControl.add(new Option(p.no + '  ' + p.name, 'project/' + p.no));
  const requestedScope = location.hash.slice(1);
  if (Array.from(scopeControl.options).some(option => option.value === requestedScope)) scope = requestedScope;
  scopeControl.disabled = false;
  q('device-choice').disabled = false;
  if (narrow.matches) document.querySelector('.inspector').open = false;
  renderView();
  message(signature(draft) === signature(base) ? '공개 배치와 같음' : '저장된 초안');
  try {
    const { initPublisher } = await import('./editor-publish.js');
    initPublisher({
      getDraft: () => draft, getBase: () => base,
      onSuccess: doc => { base = doc; persist(); }
    });
    q('publish-open').disabled = false;
  } catch (error) {
    message('공개 도구를 열 수 없습니다. 새로고침하세요.', true);
    console.error(error);
  }
}

start().catch(error => {
  message('도판을 불러오지 못했습니다. 새로고침하세요.', true);
  console.error(error);
});
