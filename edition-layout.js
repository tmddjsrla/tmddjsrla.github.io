import { arrange, plateWidth } from './layout.js?v=7';
export { widthFromFraction, fractionFromWidth } from './layout.js?v=7';

// Project pages follow the saved sequence. Each visit to all uses its own seed.
export function editorItems(archive, scope, seed = scope) {
  if (scope !== 'images') {
    const project = archive.projects.find(p => scope === 'project/' + p.no);
    return project ? archive.items.filter(item => item.project === project.name) : [];
  }
  let state = 2166136261;
  for (const c of String(seed)) state = Math.imul(state ^ c.charCodeAt(0), 16777619);
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const items = [...archive.items];
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function positionBox(item, width, labelHeight) {
  const w = plateWidth(item, width);
  const h = Math.ceil(w * item.height / item.width) + labelHeight;
  const x = Math.max(0, Math.min(width - w, item.position.x * width));
  const y = Math.max(0, item.position.y * width);
  return { x, y, w, h, right: x + w, bottom: y + h };
}

function overlap(a, b) {
  // Ignore subpixel rounding when a pair of edges is flush on the reference canvas.
  return a.x < b.right - .5 && b.x < a.right - .5 && a.y < b.bottom - .5 && b.y < a.bottom - .5;
}

function moveDown(box, y) {
  box.y = y;
  box.bottom = y + box.h;
}

// The authored canvas can contain deliberate overlaps. On a narrower screen,
// increasing a plate's relative size should not hide a neighbour that was clear.
function positionProject(items, width, seed, labelHeight) {
  const boxes = new Array(items.length);
  const placed = [];
  const automatic = [];
  items.forEach((item, i) => {
    if (!item.position) { automatic.push(i); return; }
    const reference = positionBox(item, item.positionWidth, labelHeight);
    const box = positionBox(item, width, labelHeight);
    if (width !== item.positionWidth) {
      const previous = placed.at(-1)?.box;
      if (previous && box.y <= previous.y) moveDown(box, previous.y + (box.x < previous.x ? 1 : 0));
      for (const other of placed) {
        if (overlap(box, other.box) && !overlap(reference, other.reference)) moveDown(box, other.box.bottom + 7);
      }
    }
    placed.push({box, reference});
    boxes[i] = box;
  });
  // Plates added to the catalogue later still appear, after the authored group.
  if (automatic.length) {
    const offset = Math.ceil(placed.reduce((bottom, p) => Math.max(bottom, p.box.bottom), 0)) + 20;
    const extra = arrange(automatic.map(i => items[i]), width, seed, labelHeight, true);
    automatic.forEach((index, i) => {
      const box = extra[i];
      moveDown(box, box.y + offset);
      box.pocket.y += offset;
      box.pocket.bottom += offset;
      boxes[index] = box;
    });
  }
  return boxes;
}

export function layoutForView(items, width, scope, labelHeight, seed = scope) {
  if (!Number.isFinite(width) || width <= 0 || !items.length) return [];
  if (scope !== 'images' && items.some(item => item.position)) return positionProject(items, width, seed, labelHeight);
  return arrange(items, width, seed, labelHeight, scope !== 'images');
}
