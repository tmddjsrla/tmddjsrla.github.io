import { arrange } from './layout.js?v=2';

export const deviceForWidth = width => width < 650 ? 'mobile' : 'desktop';

// The editor can reopen an unedited mixed edition in the same starting order.
// Public visitors get a different mix by passing their own visit seed.
export function editorItems(archive, scope, seed = scope) {
  if (scope !== 'images') {
    const project = archive.projects.find(p => scope === 'project/' + p.no);
    return project ? archive.items.filter(item => item.project === project.name) : [];
  }
  let state = 2166136261;
  for (const c of String(seed)) state = Math.imul(state ^ c.charCodeAt(0), 16777619);
  const items = archive.items.slice();
  for (let i = items.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = Math.floor(state / 4294967296 * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  const lead = items.findIndex(item => ['Rendering', 'Model', 'Photograph'].includes(item.type)
    && ['large', 'medium'].includes(item.scale) && item.width / item.height > .7);
  if (lead > 0) items.unshift(...items.splice(lead, 1));
  return items;
}

function positions(edition, scope, device) {
  return edition?.version === 1 && edition.views?.[scope]?.[device]?.plates || {};
}

function valid(plate) {
  return plate && [plate.x, plate.y, plate.w].every(Number.isFinite) && plate.w > 0;
}

export function hasAuthoredView(items, scope, device, edition) {
  const plates = positions(edition, scope, device);
  return items.some(item => valid(plates[item.id]));
}

function fromFraction(item, plate, width, labelHeight) {
  const w = Math.min(width, Math.max(1, plate.w * width));
  const x = Math.max(0, Math.min(width - w, plate.x * width));
  const y = Math.max(0, plate.y * width);
  const h = Math.ceil(w * item.height / item.width) + labelHeight;
  return { x, y, w, h, right: x + w, bottom: y + h };
}

export function layoutForView(items, width, scope, device, edition, labelHeight, seed = scope) {
  if (!Number.isFinite(width) || width <= 0 || !items.length) return [];
  const plates = positions(edition, scope, device);
  const boxes = new Array(items.length);
  const remaining = [];
  let lastBottom = 0;
  items.forEach((item, i) => {
    const plate = plates[item.id];
    if (valid(plate) && Number.isFinite(plate.y * width)) {
      boxes[i] = fromFraction(item, plate, width, labelHeight);
      lastBottom = Math.max(lastBottom, boxes[i].bottom);
    } else {
      remaining.push(i);
    }
  });
  if (remaining.length === items.length) return arrange(items, width, seed, labelHeight, scope !== 'images');
  if (remaining.length) {
    const offset = Math.ceil(lastBottom) + 20;
    const extra = arrange(remaining.map(i => items[i]), width, seed, labelHeight, scope !== 'images');
    remaining.forEach((index, i) => {
      const b = extra[i];
      boxes[index] = { x: b.x, y: b.y + offset, w: b.w, h: b.h, right: b.right, bottom: b.bottom + offset,
        pocket: { ...b.pocket, y: b.pocket.y + offset, bottom: b.pocket.bottom + offset } };
    });
  }
  return boxes;
}

export function snapshotView(items, boxes, width) {
  const plates = {};
  if (Number.isFinite(width) && width > 0) {
    items.forEach((item, i) => {
      const box = boxes[i];
      if (valid(box)) {
        const w = Math.min(1, box.w / width);
        plates[item.id] = {
          x: Math.max(0, Math.min(1 - w, box.x / width)),
          y: Math.max(0, box.y / width),
          w
        };
      }
    });
  }
  return { plates };
}
