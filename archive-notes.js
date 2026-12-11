import { measureNoteHeight, planFieldNotes } from './note-layout.js?v=16';

const clamp = (value, low, high) => Math.max(low, Math.min(value, high));

// Each plate has one annotation. Scrolling, hovering and pinning change its ink;
// the words, line breaks, link targets and coordinates stay in place.
export function createFieldNotes(field, {activate, openProject, fullSize}) {
  const pen = document.createElement('canvas').getContext('2d');
  let entries = [], cards = [], boxes = [], labelHeight = 13;
  let pinned = -1, hovered = -1, leaveTimer, scrollFrame, currentFont;
  function measure(part, text) {
    if (currentFont !== part.font) {
      currentFont = part.font;
      pen.font = part.font;
    }
    return pen.measureText(text).width;
  }

  function prepare(items, links, projects) {
    clearTimeout(leaveTimer);
    cards = links;
    boxes = [];
    pinned = hovered = -1;
    const fragment = document.createDocumentFragment();
    const metrics = new Map();
    const byItem = new Map();
    entries = items.map((item, i) => {
      const project = projects.get(item.project);
      const node = document.createElement('aside');
      node.id = 'note-' + item.id;
      node.className = 'note plate-note';
      node.dataset.index = i;
      node.dataset.id = item.id;
      node.setAttribute('aria-label', item.number + ' notes');
      const parts = [];
      function add(tag, cls, text, space, href) {
        if (!text) return;
        const child = document.createElement(tag);
        child.className = cls;
        if (href) {
          child.href = href;
          child.tabIndex = -1;
          if (cls === 'note-meta') child.addEventListener('click', e => openProject(e,i));
          else {
            child.target = '_blank';
            child.rel = 'noopener';
            child.setAttribute('aria-label', 'Enlarge plate ' + item.number);
            child.addEventListener('click', e => fullSize(e,i));
          }
        }
        node.append(child);
        parts.push({node:child, text, space});
      }
      add('a','note-meta',[project.name,project.year].filter(Boolean).join(' · '),0,'#project/' + project.no);
      add('h2','note-title',item.title,3);
      add('p','note-copy',[item.caption,item.detail].filter(Boolean).join(' '),2);
      for (const credit of new Set([project.credit,item.credit])) add('p','note-credit',credit,3);
      add('a','note-action','full size',4,item.src);
      fragment.append(cards[i],node);
      cards[i].setAttribute('aria-details',node.id);
      byItem.set(item, parts);
      return {item, node, parts, copy:parts.find(part => part.node.className === 'note-copy')};
    });
    field.replaceChildren(fragment);
    for (const entry of entries) for (const part of entry.parts) {
      const cls = part.node.className;
      if (!metrics.has(cls)) {
        const css = getComputedStyle(part.node);
        metrics.set(cls, {font:css.fontWeight + ' ' + css.fontSize + ' ' + css.fontFamily,
          leading:Math.ceil(parseFloat(css.fontSize) * 1.17)});
      }
      Object.assign(part,metrics.get(cls));
    }
    return (item, width) => measureNoteHeight(byItem.get(item), width, measure) + 1;
  }

  function updateVisibility() {
    scrollFrame = 0;
    const top = field.getBoundingClientRect().top;
    const height = innerHeight, labelEdge = clamp(height * .16, 44, 155);
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i], box = boxes[i];
      if (!box || !entry.plan) continue;
      // Track the middle of a short caption. For a long one, keep it readable
      // while its middle lines pass through the same part of the viewport.
      const inset = Math.min((entry.plan.bottom - entry.top) / 2, height * .32);
      const fromTop = (top + entry.plan.bottom - inset) / height;
      const fromBottom = 1 - (top + entry.top + inset) / height;
      const t = clamp((Math.min(fromTop, fromBottom) - .16) / .22, 0, 1);
      const ink = (t * t * (3 - 2 * t)).toFixed(3);
      if (entry.ink !== ink) {
        entry.node.style.setProperty('--visibility',ink);
        entry.node.classList.toggle('is-dormant', ink === '0.000');
        entry.ink = ink;
      }
      const labelInk = clamp(Math.min(top + box.bottom, height - top - box.bottom + labelHeight) / labelEdge, 0, 1).toFixed(2);
      if (entry.labelInk !== labelInk) {
        cards[i].lastElementChild.style.setProperty('--visibility',labelInk);
        entry.labelInk = labelInk;
      }
    }
  }
  function requestVisibility() {
    if (!scrollFrame) scrollFrame = requestAnimationFrame(updateVisibility);
  }
  window.addEventListener('scroll', requestVisibility, {passive:true});
  window.addEventListener('resize', requestVisibility);

  function paint(i) {
    if (i < 0 || !entries[i]) return;
    const {node, item} = entries[i], active = i === hovered || i === pinned;
    node.id = i === pinned ? 'annotation' : 'note-' + item.id;
    node.classList.toggle('is-pinned',i === pinned);
    node.classList.toggle('is-emphasized',active);
    cards[i].classList.toggle('is-emphasized',active);
    cards[i].setAttribute('aria-details',node.id);
    for (const link of node.querySelectorAll('a')) link.tabIndex = active ? 0 : -1;
  }
  function pin(i, reveal = false) {
    const previous = pinned;
    pinned = i;
    paint(previous);
    paint(i);
    if (!reveal || !entries[i]?.plan) return;
    const rect = entries[i].node.getBoundingClientRect();
    const readable = Math.min(rect.height, 96, innerHeight * .24);
    const edge = 12;
    // A tap at the screen edge can select a plate whose caption is just offscreen.
    const down = rect.top + readable + edge - innerHeight;
    const up = rect.bottom - readable - edge;
    const delta = Math.max(0, down) + Math.min(0, up);
    if (delta) window.scrollBy({top:delta, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
  }
  function hover(i) {
    clearTimeout(leaveTimer);
    if (hovered === i) return;
    const previous = hovered;
    hovered = i;
    paint(previous);
    paint(i);
  }
  function layout(newBoxes, baseHeight, numberHeight, selected) {
    boxes = newBoxes;
    labelHeight = numberHeight;
    const plans = planFieldNotes(field.clientWidth, boxes, entries.map(e=>e.parts), measure);
    let bottom = baseHeight, firstMiddle = Infinity, lastMiddle = 0;
    entries.forEach((entry,i) => {
      const plan = plans[i];
      if (!plan?.lines.length) { entry.node.hidden = true; return; }
      entry.node.hidden = false;
      entry.plan = plan;
      entry.top = Math.min(...plan.lines.map(l => l.y));
      const middle = (entry.top + plan.bottom) / 2;
      firstMiddle = Math.min(firstMiddle,middle);
      lastMiddle = Math.max(lastMiddle,middle);
      const left = Math.min(...plan.lines.map(l => l.x));
      Object.assign(entry.node.style,{left:left+'px',top:entry.top+'px',
        width:(Math.max(...plan.lines.map(l => l.right))-left)+'px',height:(plan.bottom-entry.top)+'px'});
      for (const part of entry.parts) part.node.replaceChildren();
      for (const l of plan.lines) {
        const part = entry.parts[l.pi], span = document.createElement('span');
        span.className = 'line';
        span.style.left = (l.x-left)+'px';
        span.style.top = (l.y-entry.top)+'px';
        span.style.lineHeight = part.leading+'px';
        span.textContent = l.text;
        part.node.append(span, document.createTextNode(' '));
      }
      bottom = Math.max(bottom,plan.bottom + 16);
    });
    // Allow even the first and last captions to reach the reading band.
    const main = field.parentElement;
    main.style.paddingTop = Math.max(0, innerHeight * .44 - main.offsetTop - firstMiddle) + 'px';
    field.style.height = (boxes.length ? Math.max(bottom, lastMiddle + innerHeight * .48) : bottom) + 'px';
    pin(selected);
    updateVisibility();
  }
  function targetIndex(target) {
    const node = target instanceof Element && target.closest('[data-index]');
    return node && field.contains(node) ? Number(node.dataset.index) : -1;
  }
  function leave() {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => hover(-1),150);
  }
  field.addEventListener('pointerover', e => {
    const i = targetIndex(e.target);
    if (e.pointerType !== 'touch' && i >= 0) hover(i);
  });
  field.addEventListener('pointerout', e => {
    if (e.pointerType !== 'touch' && targetIndex(e.target) >= 0 && targetIndex(e.relatedTarget) < 0) leave();
  });
  field.addEventListener('focusin', e => {
    const i = targetIndex(e.target);
    if (i >= 0 && e.target.matches(':focus-visible')) hover(i);
  });
  field.addEventListener('focusout', e => { if (targetIndex(e.relatedTarget) < 0) leave(); });
  field.addEventListener('click', e => {
    if (e.target.closest('a,button')) return;
    const node = e.target.closest('.plate-note');
    if (node) activate(Number(node.dataset.index),e);
  });
  function limitCopyLines(maxLines) {
    for (const entry of entries) if (entry.copy) entry.copy.maxLines = maxLines;
  }
  return {prepare, layout, pin, limitCopyLines, clearHover:() => hover(-1)};
}
