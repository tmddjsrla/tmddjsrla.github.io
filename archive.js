import { createFieldNotes } from './archive-notes.js?v=16';
import { createPlateZoom } from './plate-zoom.js?v=12';
import { editorItems, galleryLayout } from './edition-layout.js?v=15';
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
const zoom = createPlateZoom();
const notes = createFieldNotes(field, {
  activate,
  openProject(event, i) {
    const destination = 'project/' + byProject.get(visible[i].project).no;
    positions.delete(destination);
    if (page === destination) window.scrollTo(0, 0);
  },
  fullSize(event, i) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    zoom.open(visible[i], cards[i], i === selected ? player : null);
  }
});
const preview = new URLSearchParams(location.search).get('preview') === '1';
let visit = String(Math.random());
let rawArchive, archive, itemByKey, byProject, mixed, edition;
let page, visible = [], cards = [], boxes = [], selected = -1, fieldHeight = 0;
let fieldOrigin = 0;
let measurePocket;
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
  link.dataset.index = i;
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
  link.addEventListener('click', event => activate(i, event));
  return link;
}

function activate(i, event) {
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  const item = visible[i];
  if (selected === i) {
    if (page === 'images') {
      const destination = 'project/' + byProject.get(item.project).no;
      positions.delete(destination);
      location.hash = destination;
    } else zoom.open(item, cards[i], player);
    return;
  }
  const href = plateHash(item);
  if (selected < 0) history.pushState({parent:page, fromField:true},'',href);
  else history.replaceState({parent:page, fromField:history.state?.fromField},'',href);
  select(i, false, true);
}

function layout() {
  const width = field.clientWidth;
  if (!cards.length) {
    boxes = [];
    fieldHeight = 0;
    notes.layout(boxes,0,13,-1);
    return;
  }
  if (!width) return;
  const label = cards[0].lastElementChild;
  const compact = matchMedia('(max-width: 650px), (max-width: 950px) and (max-height: 530px)').matches;
  notes.limitCopyLines(page === 'images' && compact ? 4 : 0);
  const labelHeight = Math.ceil(label.offsetHeight + parseFloat(getComputedStyle(label).marginTop));
  boxes = galleryLayout(visible, width, page, labelHeight, page === 'images' ? visit : page, innerHeight, measurePocket);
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
  notes.layout(boxes, fieldHeight, labelHeight, selected);
  fieldOrigin = field.getBoundingClientRect().top + scrollY;
  if (player) positionPlayer();
}

function positionPlayer() {
  const box = boxes[selected];
  player.style.left = box.x + 'px';
  player.style.top = box.y + 'px';
  player.style.width = box.w + 'px';
}

function clearSelection(updateNotes = true) {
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
    cards[selected].setAttribute('aria-details','note-'+item.id);
    cards[selected].href = plateHash(item);
    if (item.animatedThumb) cards[selected].firstElementChild.src = platePreview(item);
  }
  selected = -1;
  if (updateNotes) notes.pin(-1);
}
function select(i, reveal = false, fromClick = false) {
  clearSelection(false);
  selected = i;
  const item = visible[i];
  cards[i].setAttribute('aria-expanded','true');
  cards[i].setAttribute('aria-details','annotation');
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
    player.dataset.index = i;
    player.addEventListener('click', event => {
      // Leave the native transport bar available in the inline player.
      const bounds = player.getBoundingClientRect();
      if (!zoom.isOpen && event.detail && event.clientY < bounds.bottom - 48) activate(i, event);
    });
    cards[i].after(player);
    positionPlayer();
    if (fromClick) player.play().catch(() => {});
  } else cards[i].firstElementChild.src = item.src;
  if (reveal) cards[i].scrollIntoView({block:'center'});
  notes.pin(i, fromClick);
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
  clearSelection(false);
  page = next;
  indexToggle.textContent = project?.name || 'index';
  indexToggle.setAttribute('aria-label', project ? project.name + ', project index' : 'index');
  visible = project ? editorItems(archive, next) : mixed;
  cards = visible.map(makeCard);
  measurePocket = notes.prepare(visible, cards, byProject);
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
  if (zoom.isOpen) zoom.close(true);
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
  if (zoom.isOpen || e.target.closest('dialog')) return;
  if (!index.contains(e.target)) setIndex(false);
  if (selected >= 0 && !e.target.closest('a, button, nav, .note, .plate-video')) dismiss();
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || zoom.isOpen || e.defaultPrevented) return;
  notes.clearHover();
  if (!indexMenu.inert) { setIndex(false); indexToggle.focus(); }
  else if (selected >= 0) { cards[selected].focus({preventScroll:true}); dismiss(); }
});
navigation.addEventListener('click', () => { setIndex(false); });
let lastWidth = 0, lastHeight = 0, resizeFrame;
function checkViewport() {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    const width = field.clientWidth, height = innerHeight;
    // A phone browser's address bar can expand and collapse repeatedly during a scroll.
    const heightChanged = Math.abs(height-lastHeight) > Math.max(95, lastHeight * .18);
    if (width !== lastWidth || heightChanged) {
      const note = selected >= 0 && !zoom.isOpen && document.getElementById('annotation');
      let anchor;
      if (note && lastHeight) {
        const oldTop = fieldOrigin + note.offsetTop - scrollY;
        const start = Math.max(0, oldTop), end = Math.min(lastHeight, oldTop + note.offsetHeight);
        if (start < end) {
          const middle = (start + end) / 2;
          anchor = {inNote:(middle - oldTop) / note.offsetHeight, onScreen:middle / lastHeight};
        }
      }
      lastWidth = width;
      lastHeight = height;
      if (page) layout();
      if (anchor) {
        const rect = note.getBoundingClientRect();
        window.scrollBy({top:rect.top + anchor.inNote * rect.height - height * anchor.onScreen, behavior:'instant'});
      }
    }
  });
}
new ResizeObserver(checkViewport).observe(field);
window.addEventListener('resize', checkViewport);

try {
  const response = await fetch('archive.json?v=16', { cache: 'no-cache' });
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
