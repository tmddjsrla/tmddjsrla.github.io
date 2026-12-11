import { placeText } from './layout.js?v=9';
import { editorItems, layoutForView } from './edition-layout.js?v=9';
import { applyEdition, draftKey, loadEdition, loadPublishedEdition, platePreview, publishedKey } from './edition-store.js?v=10';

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
document.querySelector('#signature').addEventListener('click', reopenAll);
const heading = document.querySelector('h1');
const description = document.querySelector('#project-description');
const status = document.querySelector('#status');
const note = document.createElement('aside');
note.id = 'annotation';
note.className = 'note';
const pen = document.createElement('canvas').getContext('2d');
const preview = new URLSearchParams(location.search).get('preview') === '1';
let visit = String(Math.random());
let rawArchive, archive, itemByKey, byProject, mixed, edition;
let page, visible = [], cards = [], boxes = [], selected = -1, fieldHeight = 0;
let selectionHeight = .25;
let player;
const positions = new Map();

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

async function readEdition() {
  if (preview) return (await loadEdition(rawArchive)).draft;
  return loadPublishedEdition(rawArchive);
}

function installEdition(settings) {
  edition = settings;
  archive = applyEdition(rawArchive, edition);
  byProject = new Map(archive.projects.map(p => [p.name, p]));
  itemByKey = new Map();
  for (const item of archive.items) {
    for (const key of item.aliases || []) itemByKey.set(encodeURIComponent(key), item);
  }
  for (const item of archive.items) {
    itemByKey.set(encodeURIComponent(item.id), item);
    itemByKey.set(item.number, item);
  }
  mixed = editorItems(archive, 'images', visit);
}

function reopenAll(event) {
  if (!archive || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  setIndex(false);
  visit = String(Math.random());
  mixed = editorItems(archive, 'images', visit);
  if (location.hash !== '#images') history.pushState(null, '', '#images');
  render('images', true);
  positions.delete('images');
  window.scrollTo(0, 0);
  document.title = 'Architecture archive · Seungeon Kim';
}

const plateHash = item => '#plate/' + encodeURIComponent(item.id);

function makeCard(item, i) {
  const link = el('a', 'plate');
  link.href = plateHash(item);
  link.setAttribute('aria-label', [item.number, item.title || item.project].join(' '));
  link.dataset.id = item.id;
  if (item.mediaType?.startsWith('video/')) {
    link.classList.add('has-video');
    link.setAttribute('aria-label', [item.number, item.title || item.project, 'Play video'].join(' '));
  }
  link.setAttribute('aria-expanded', 'false');
  const img = el('img');
  img.alt = '';
  img.width = item.width;
  img.height = item.height;
  img.style.aspectRatio = item.width + ' / ' + item.height;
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
    select(i, false, fraction, true);
  });
  return link;
}

function layout() {
  const width = field.clientWidth;
  if (!cards.length) {
    boxes = [];
    fieldHeight = 0;
    field.style.height = '0px';
    return;
  }
  if (!width) return;
  const label = cards[0].lastElementChild;
  const labelHeight = Math.ceil(label.offsetHeight + parseFloat(getComputedStyle(label).marginTop));
  boxes = layoutForView(visible, width, page, labelHeight, page === 'images' ? visit : page);
  boxes.forEach((box,i) => {
    const link = cards[i], img = link.firstElementChild, item = visible[i];
    link.style.left = box.x + 'px';
    link.style.top = box.y + 'px';
    link.style.width = box.w + 'px';
    const full = i === selected || (item.mediaType !== 'image/gif' && box.w * (window.devicePixelRatio || 1) > item.thumbWidth);
    const file = full && !link.classList.contains('has-video') ? item.src : platePreview(item);
    if (img.getAttribute('src') !== file) img.src = file;
  });
  fieldHeight = Math.max(...boxes.map(b => b.bottom)) + 38;
  field.style.height = fieldHeight + 'px';
  if (selected >= 0) { if (player) positionPlayer(); annotate(); }
}

function positionPlayer() {
  const box = boxes[selected];
  player.style.left = box.x + 'px';
  player.style.top = box.y + 'px';
  player.style.width = box.w + 'px';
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
  add('a','note-meta',[project.name, project.year].filter(Boolean).join(' · '),0,'#project/' + project.no);
  add('h2','note-title',item.title,3);
  add('p','', [item.caption, item.detail].filter(Boolean).join(' '),2);
  for (const credit of new Set([project.credit, item.credit])) add('p','note-credit',credit,3);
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
  if (player) {
    player.pause();
    player.remove();
    player.removeAttribute('src');
    player.load();
    player = null;
  }
  if (selected >= 0 && cards[selected]) {
    const item = visible[selected];
    cards[selected].setAttribute('aria-expanded','false');
    cards[selected].removeAttribute('aria-details');
    cards[selected].href = plateHash(item);
    if (item.animatedThumb) cards[selected].firstElementChild.src = platePreview(item);
  }
  selected = -1;
  note.remove();
  field.style.height = fieldHeight + 'px';
}
function select(i, reveal = false, fraction = .25, playVideo = false) {
  clearSelection();
  selected = i;
  selectionHeight = Math.max(0, Math.min(1, fraction));
  const item = visible[i];
  cards[i].setAttribute('aria-expanded','true');
  cards[i].setAttribute('aria-details',note.id);
  if (page === 'images') cards[i].href = '#project/' + byProject.get(item.project).no;
  if (cards[i].classList.contains('has-video')) {
    player = el('video','plate-video');
    player.width = item.width;
    player.height = item.height;
    player.controls = true;
    player.playsInline = true;
    player.preload = 'metadata';
    player.poster = item.thumb;
    player.src = item.src;
    player.setAttribute('aria-label', [item.number, item.title || item.project].join(' '));
    cards[i].after(player);
    positionPlayer();
    if (playVideo) player.play().catch(() => {});
  } else cards[i].firstElementChild.src = item.src;
  if (reveal) cards[i].scrollIntoView({block:'center'});
  annotate();
  document.title = [item.number, item.title, item.project].filter(Boolean).join(' · ');
}
function dismiss() {
  if (history.state?.fromField) history.back();
  else {
    history.replaceState(null,'','#' + page);
    route();
  }
}

function render(next, force = false) {
  const project = archive.projects.find(p => next === 'project/' + p.no);
  next = project ? next : 'images';
  if (next === page && !force) return;
  if (page) positions.set(page, window.scrollY);
  clearSelection();
  page = next;
  visible = project ? editorItems(archive, next) : mixed;
  cards = visible.map(makeCard);
  field.replaceChildren(...cards);
  heading.className = project ? '' : 'sr-only';
  heading.textContent = project ? project.no + '  ' + project.name : 'Architecture archive';
  description.hidden = !project;
  const paragraphs = project?.description.split(/\n\s*\n/).filter(Boolean) || [];
  description.replaceChildren(...paragraphs.map(text => el('p', '', text)));
  for (const a of navigation.children) {
    if (a.getAttribute('href') === '#' + page) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  layout();
  window.scrollTo(0, positions.get(page) || 0);
}

function route(force = false) {
  const hash = location.hash.slice(1);
  const [kind,key] = hash.split('/');
  const item = (kind === 'plate' || kind === 'image') && itemByKey.get(key);
  setIndex(hash === 'projects');
  if (item) {
    const p = byProject.get(item.project);
    const parent = history.state?.parent;
    const next = parent === 'images' || parent === 'project/' + p.no ? parent : 'project/' + p.no;
    const direct = next !== page;
    render(next, force);
    return select(visible.indexOf(item), direct || !history.state?.fromField);
  }
  clearSelection();
  render(hash, force);
  document.title = heading.textContent + ' · Seungeon Kim';
}

document.addEventListener('click', e => {
  if (!index.contains(e.target)) setIndex(false);
  if (selected >= 0 && !e.target.closest('a, button, nav, .note, .plate-video')) dismiss();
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
  const response = await fetch('archive.json?v=10', { cache: 'no-cache' });
  if (!response.ok) throw Error();
  rawArchive = await response.json();
  installEdition(await readEdition());
  for (const p of [{no:'',name:'all'}, ...archive.projects]) {
    const link = el('a');
    link.style.setProperty('--row', navigation.childElementCount);
    link.href = p.no ? '#project/' + p.no : '#images';
    if (!p.no) link.addEventListener('click', reopenAll);
    link.append(el('span','',p.no), el('span','',p.name));
    navigation.append(link);
  }
  status.hidden = true;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.addEventListener('hashchange', () => route());
  let revision = 0;
  async function refresh() {
    const current = ++revision;
    try {
      const settings = await readEdition();
      if (revision === current && JSON.stringify(settings) !== JSON.stringify(edition)) {
        installEdition(settings);
        route(true);
      }
    } catch (error) {
      console.error('Could not refresh the archive.', error);
    }
  }
  window.addEventListener('storage', event => {
    if (event.key === publishedKey || (preview && event.key === draftKey)) refresh();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  route();
} catch (error) {
  status.hidden = false;
  status.textContent = 'The archive could not be loaded. Reload to try again.';
  console.error(error);
}
