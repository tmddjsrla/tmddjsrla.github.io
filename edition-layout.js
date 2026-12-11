import { arrange, arrangeMobileGallery, mobilePlateWidth, numberWidth, plateWidth, reserveProjectNotes, spaceGallery } from './layout.js?v=15';
export { widthFromFraction, fractionFromWidth, numberWidth } from './layout.js?v=15';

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

const clearance = 3;
// Normalized positions multiplied back into pixels can differ at a shared edge by ~1e-12.
const epsilon = 0.000001;
const clamp = (value, low, high) => Math.max(low, Math.min(value, high));

function at(box, x, y) {
  return { ...box, x, y, right: x + Math.max(box.w, box.labelWidth || 0), bottom: y + box.h };
}

function collides(box, obstacle) {
  return box.x < obstacle.right + clearance - epsilon && box.right > obstacle.x - clearance + epsilon &&
    box.y < obstacle.bottom + clearance - epsilon && box.bottom > obstacle.y - clearance + epsilon;
}

// For each candidate height, project the desired x onto the free horizontal intervals.
// Between obstacle edges the same intervals are available, so only the target height
// and the upper/lower contact heights can be nearest. Equidistant edges favour the
// previous pointer position to avoid switching sides while sliding along an edge.
export function nearestFreeBox(box, obstacles, canvasWidth, previous = box, after = null) {
  const occupiedW = Math.max(box.w, box.labelWidth || 0);
  const maxX = Math.max(0, canvasWidth - occupiedW);
  const minY = after?.y ?? 0;
  const target = at(box, clamp(box.x, 0, maxX), Math.max(minY, box.y));
  const minXAt = y => after && y <= after.y ? after.x : 0;
  if (target.x >= minXAt(target.y) && !obstacles.some(other => collides(target, other))) return target;

  const byLeft = [...obstacles].sort((a, b) => a.x - b.x);
  const heights = new Set([target.y, minY]);
  if (after) heights.add(minY + 1); // A new row can start to the left of the preceding number.
  for (const other of obstacles) {
    heights.add(other.y - clearance - target.h);
    heights.add(other.bottom + clearance);
  }
  let best, distance = Infinity, travel = Infinity;
  for (const y of heights) {
    const dy = y - box.y;
    if (y < minY || dy * dy > distance + epsilon) continue;
    let left = minXAt(y);

    function consider(right) {
      if (left > right) return;
      const x = clamp(box.x, left, right);
      const d = (x - box.x) ** 2 + dy ** 2;
      const t = (x - previous.x) ** 2 + (y - previous.y) ** 2;
      if (d < distance - epsilon || (Math.abs(d - distance) <= epsilon && t < travel)) {
        best = at(box, x, y);
        distance = d;
        travel = t;
      }
    }

    for (const other of byLeft) {
      if (y >= other.bottom + clearance - epsilon || y + target.h <= other.y - clearance + epsilon) continue;
      consider(Math.min(maxX, other.x - clearance - occupiedW));
      left = Math.max(left, other.right + clearance);
      if (left > maxX) break;
    }
    consider(maxX);
  }
  return best;
}

// With a fixed upper-left corner, growing further can only increase the occupied
// rectangle. Find the largest requested whole-pixel width that still fits.
export function resizeFreeBox(current, desiredWidth, ratio, labelHeight, obstacles, canvasWidth) {
  const desired = clamp(Math.round(desiredWidth), 1, Math.max(1, Math.floor(canvasWidth - current.x + epsilon)));
  const sized = w => at({...current, w, h: Math.ceil(w * ratio) + labelHeight}, current.x, current.y);
  const fits = w => {
    const box = sized(w);
    return !obstacles.some(other => collides(box, other));
  };
  if (fits(desired)) return sized(desired);
  let low = 1, high = desired - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(mid)) low = mid;
    else high = mid - 1;
  }
  return sized(low);
}

function positionBox(item, width, labelHeight, profile) {
  const authored = plateWidth(item, width);
  const w = profile?.strength ? mobilePlateWidth(item, width, profile) : authored;
  const h = Math.ceil(w * item.height / item.width) + labelHeight;
  const labelWidth = numberWidth(item.number, item.mediaType, labelHeight);
  // Scaling a saved plate about its horizontal centre keeps its relationship
  // to its neighbours when moving from the editing canvas to a phone.
  return at({w, h, labelWidth}, item.position.x * width + (authored-w)/2, item.position.y * width);
}

function positionProject(items, width, seed, labelHeight, profile) {
  const boxes = new Array(items.length);
  const placed = [];
  const automatic = [];
  items.forEach((item, i) => {
    if (!item.position) { automatic.push(i); return; }
    const target = positionBox(item, width, labelHeight, profile);
    const box = nearestFreeBox(target, placed, width, target, placed.at(-1));
    placed.push(box);
    boxes[i] = box;
  });
  // Plates added to the catalogue later still appear, after the authored group.
  if (automatic.length) {
    const offset = Math.ceil(placed.reduce((bottom, p) => Math.max(bottom, p.bottom), 0)) + 20;
    const remaining = automatic.map(i => items[i]);
    const extra = profile?.strength ? arrangeMobileGallery(remaining, width, seed, labelHeight, true, profile) :
      arrange(remaining, width, seed, labelHeight, true, profile?.measureNoteHeight, profile?.height);
    automatic.forEach((index, i) => {
      const box = extra[i];
      box.y += offset;
      box.bottom += offset;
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

export function galleryLayout(items, width, scope, labelHeight, seed = scope, viewportHeight = 0, measureNoteHeight) {
  if (!Number.isFinite(width) || width <= 0 || !items.length) return [];
  const height = viewportHeight || width * 1.8;
  const narrow = clamp((750 - width) / 300, 0, 1);
  const landscape = clamp((530 - height) / 160, 0, 1) * clamp((990 - width) / 170, 0, 1);
  const profile = {strength:Math.max(narrow, landscape), height, measureNoteHeight};
  const grouped = scope !== 'images';
  let boxes;
  if (grouped && items.some(item => item.position)) {
    const targets = positionProject(items, width, seed, labelHeight, profile);
    boxes = measureNoteHeight ? reserveProjectNotes(items, targets, width, profile) : targets;
  } else if (profile.strength) {
    boxes = arrangeMobileGallery(items, width, seed, labelHeight, grouped, profile);
  } else {
    boxes = arrange(items, width, seed, labelHeight, grouped, measureNoteHeight, height);
  }
  return spaceGallery(boxes, items, width, height, grouped);
}
