import { placeText } from './layout.js?v=3';
import { deviceForWidth, editorItems, hasAuthoredView, layoutForView } from './edition-layout.js?v=3';

const field = document.querySelector('#field');
const index = document.querySelector('#index');
const navigation = document.querySelector('#project-links');
const indexToggle = document.querySelector('#index-toggle');
const indexMenu = document.querySelector('#index-menu');

function setIndex(open) {
  index.classList.toggle('is-open', open);
  indexToggle.setAttribute('aria-expanded', String(open));
  indexMenu.inert = !open;
}
indexToggle.addEventListener('click', () => setIndex(indexMenu.inert));
document.querySelector('#signature').addEventListener('click', () => {
  setIndex(false);
  positions.delete('images');
  if (page === 'images') window.scrollTo(0, 0);
});
const heading = document.querySelector('h1');
const description = document.querySelector('#project-description');
const status = document.querySelector('#status');
const note = document.createElement('aside');
note.id = 'annotation';
note.className = 'note';
const pen = document.createElement('canvas').getContext('2d');
const preview = new URLSearchParams(location.search).get('preview') === '1';
const visit = preview ? 'images' : String(Math.random());
let archive, itemByKey, byProject, mixed, editorMix, edition, readingOrder;
let page, visible = [], cards = [], boxes = [], selected = -1, fieldHeight = 0;
let selectionHeight = .25;
const positions = new Map();

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

async function readEdition() {
  if (preview) {
    try {
      const { loadEdition } = await import('./edition-store.js');
      const { published, draft } = await loadEdition();
      return draft ?? published;
    } catch {
      // A failed preview can still display the published arrangement.
    }
  }
  try {
    const response = await fetch('./layout-overrides.json', { cache: 'no-store' });
    if (response.ok) return await response.json();
  } catch {
    // A missing optional edition leaves the original gallery usable.
  }
  return { version: 1, views: {} };
}

function makeCard(item, i) {
  const link = el('a', 'plate');
  link.href = '#plate/' + item.number;
  link.setAttribute('aria-label', item.number + ' ' + item.title);
  link.setAttribute('aria-expanded', 'false');
  const img = el('img');
  img.alt = '';
  img.width = item.width;
  img.height = item.height;
  img.decoding = 'async';
  img.loading = i < 6 ? 'eager' : 'lazy';
  link.append(img, el('span', 'number', item.number));
  link.addEventListener('click', e => {
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (selected === i) {
      if (page !== 'images') return dismiss();
      const destination = 'project/' + byProject.get(item.project).no;
      positions.delete(destination);
      location.hash = destination;
      return;
    }
    if (selected < 0) history.pushState({parent:page, fromField:true},'',link.href);
    else history.replaceState({parent:page, fromField:history.state?.fromField},'',link.href);
    const bounds = link.getBoundingClientRect();
    const fraction = e.detail && bounds.height ? (e.clientY - bounds.top) / bounds.height : .25;
    select(i, false, fraction);
  });
  return link;
}

function layout() {
  const width = field.clientWidth;
  if (!width || !cards.length) return;
  const label = cards[0].lastElementChild;
  const labelHeight = Math.ceil(label.offsetHeight + parseFloat(getComputedStyle(label).marginTop));
  const device = deviceForWidth(width);
  const authoredHome = page === 'images' && hasAuthoredView(visible, page, device, edition);
  if (authoredHome) {
    // Use the editor's order when placing new catalogue items after an edition.
    const arranged = layoutForView(editorMix, width, page, device, edition, labelHeight);
    const byId = new Map(editorMix.map((item, i) => [item.id, arranged[i]]));
    boxes = visible.map(item => byId.get(item.id));
  } else {
    boxes = layoutForView(visible, width, page, device, edition, labelHeight, page === 'images' ? visit : page);
  }
  const order = cards.map((_, i) => i);
  if (authoredHome) order.sort((a, b) => boxes[a].y - boxes[b].y || boxes[a].x - boxes[b].x);
  if (!order.every((n, i) => n === readingOrder[i])) {
    const focus = document.activeElement;
    field.replaceChildren(...order.map(i => cards[i]));
    if (field.contains(focus)) focus.focus({ preventScroll: true });
    readingOrder = order;
  }
  boxes.forEach((box,i) => {
    const link = cards[i], img = link.firstElementChild, item = visible[i];
    link.style.left = box.x + 'px';
    link.style.top = box.y + 'px';
    link.style.width = box.w + 'px';
    const file = box.w * (window.devicePixelRatio || 1) > item.thumbWidth || i === selected ? item.src : item.thumb;
    if (img.getAttribute('src') !== file) img.src = file;
  });
  fieldHeight = Math.max(...boxes.map(b => b.bottom)) + 38;
  field.style.height = fieldHeight + 'px';
  if (selected >= 0) annotate();
}

function annotate() {
  const item = visible[selected];
  const project = byProject.get(item.project);
  note.replaceChildren();
  note.setAttribute('aria-label', item.number + ' notes');
  cards[selected].after(note);
  const content = [];
  function add(tag, cls, text, space, href) {
    if (!text) return;
    const node = el(tag, cls);
    if (href) node.href = href;
    if (cls === 'note-meta') node.addEventListener('click', () => {
      positions.delete('project/' + project.no);
      if (page === 'project/' + project.no) window.scrollTo(0, 0);
    });
    if (cls === 'note-action') {
      node.target = '_blank';
      node.rel = 'noopener';
      node.setAttribute('aria-label', 'Open full-resolution plate in a new tab');
    }
    note.append(node);
    const css = getComputedStyle(node);
    content.push({node, text, font:css.fontWeight + ' ' + css.fontSize + ' ' + css.fontFamily,
      leading:Math.ceil(parseFloat(css.fontSize) * 1.17), space});
  }
  add('a','note-meta',project.name + ' · ' + project.year,0,'#project/' + project.no);
  add('h2','note-title',item.title,3);
  add('p','', [item.caption, item.detail].filter(Boolean).join(' '),2);
  const credit = item.credit || (project.credit.includes('Team') ? project.credit : '');
  add('p','note-credit',credit,3);
  add('a','note-action','full size',4,item.src);
  const anchor = boxes[selected];
  const fieldTop = field.getBoundingClientRect().top;
  const viewTop = -fieldTop + 6;
  const viewBottom = window.innerHeight - fieldTop - 6;
  const readY = Math.max(viewTop, Math.min(viewBottom, anchor.y + anchor.h * selectionHeight));
  const plan = placeText(field.clientWidth, {...anchor, readY, viewTop, viewBottom}, boxes, content, (part, text) => {
    pen.font = part.font;
    return pen.measureText(text).width;
  });
  if (!plan) return;
  plan.lines.forEach((line,i) => {
    const span = el('span','line',line.text + ' ');
    span.style.left = line.x + 'px';
    span.style.top = line.y + 'px';
    span.style.setProperty('--wait', Math.min(i, 8) * 13 + 'ms');
    content[line.pi].node.append(span);
  });
  field.style.height = Math.max(fieldHeight, plan.bottom + 24) + 'px';
}

function clearSelection() {
  if (selected >= 0 && cards[selected]) {
    cards[selected].setAttribute('aria-expanded','false');
    cards[selected].removeAttribute('aria-details');
    cards[selected].href = '#plate/' + visible[selected].number;
  }
  selected = -1;
  note.remove();
  field.style.height = fieldHeight + 'px';
}
function select(i, reveal = false, fraction = .25) {
  clearSelection();
  selected = i;
  selectionHeight = Math.max(0, Math.min(1, fraction));
  const item = visible[i];
  cards[i].setAttribute('aria-expanded','true');
  cards[i].setAttribute('aria-details',note.id);
  if (page === 'images') cards[i].href = '#project/' + byProject.get(item.project).no;
  cards[i].firstElementChild.src = item.src;
  if (reveal) cards[i].scrollIntoView({block:'center'});
  annotate();
  document.title = item.number + ' ' + item.title + ' · ' + item.project;
}
function dismiss() {
  if (history.state?.fromField) history.back();
  else {
    history.replaceState(null,'','#' + page);
    route();
  }
}

function render(next) {
  const project = archive.projects.find(p => next === 'project/' + p.no);
  next = project ? next : 'images';
  if (next === page) return;
  if (page) positions.set(page, window.scrollY);
  clearSelection();
  page = next;
  visible = project ? editorItems(archive, next) : mixed;
  cards = visible.map(makeCard);
  readingOrder = cards.map((_, i) => i);
  field.replaceChildren(...cards);
  heading.className = project ? '' : 'sr-only';
  heading.textContent = project ? project.no + '  ' + project.name : 'Architecture archive';
  description.hidden = !project;
  description.textContent = project?.description || '';
  for (const a of navigation.children) {
    if (a.getAttribute('href') === '#' + page) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  layout();
  window.scrollTo(0, positions.get(page) || 0);
}

function route() {
  const hash = location.hash.slice(1);
  const [kind,key] = hash.split('/');
  const item = (kind === 'plate' || kind === 'image') && itemByKey.get(key);
  setIndex(hash === 'projects');
  if (item) {
    const p = byProject.get(item.project);
    const parent = history.state?.parent;
    const next = parent === 'images' || parent === 'project/' + p.no ? parent : 'project/' + p.no;
    const direct = next !== page;
    render(next);
    return select(visible.indexOf(item), direct || !history.state?.fromField);
  }
  clearSelection();
  render(hash);
  document.title = heading.textContent + ' · Seungeon Kim';
}

document.addEventListener('click', e => {
  if (!index.contains(e.target)) setIndex(false);
  if (selected >= 0 && !e.target.closest('a, button, nav, .note')) dismiss();
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!indexMenu.inert) { setIndex(false); indexToggle.focus(); }
  else if (selected >= 0) { cards[selected].focus({preventScroll:true}); dismiss(); }
});
navigation.addEventListener('click', () => { setIndex(false); });
let lastWidth;
new ResizeObserver(() => {
  if (lastWidth !== field.clientWidth) {
    lastWidth = field.clientWidth;
    layout();
  }
}).observe(field);

try {
  const [response, settings] = await Promise.all([fetch('archive.json', { cache: 'no-cache' }), readEdition()]);
  edition = settings;
  if (!response.ok) throw Error();
  archive = await response.json();
  itemByKey = new Map();
  byProject = new Map(archive.projects.map(p => [p.name,p]));
  for (const item of archive.items) {
    for (const key of [item.number,item.id,...(item.aliases || [])]) itemByKey.set(key,item);
  }
  editorMix = editorItems(archive, 'images');
  mixed = preview ? editorMix : editorItems(archive, 'images', visit);
  for (const p of [{no:'',name:'all'}, ...archive.projects]) {
    const link = el('a');
    link.style.setProperty('--row', navigation.childElementCount);
    link.href = p.no ? '#project/' + p.no : '#images';
    link.append(el('span','',p.no), el('span','',p.name));
    navigation.append(link);
  }
  status.hidden = true;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.addEventListener('hashchange',route);
  if (preview) {
    let revision = 0;
    window.addEventListener('storage', async () => {
      const current = ++revision;
      const updated = await readEdition();
      if (current === revision) {
        edition = updated;
        layout();
      }
    });
  }
  route();
} catch (error) {
  status.hidden = false;
  status.textContent = 'The archive could not be loaded. Reload to try again.';
  console.error(error);
}
