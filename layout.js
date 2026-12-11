// Plate sizes describe the reading distance of the work itself.
const scales = {
  tiny:   { min: .040, max: .075, height: .15 },
  small:  { min: .095, max: .16, height: .29 },
  medium: { min: .18, max: .29, height: .42 },
  large:  { min: .31, max: .47, height: .62 },
  wide:   { min: .53, max: .76, height: .79 }
};

function randomFor(key) {
  let state = 2166136261;
  for (const c of key) state = Math.imul(state ^ c.charCodeAt(0), 16777619);
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// The horizontal intervals left over between plates at a given height.
function clearSpans(width, boxes, y, height, gap) {
  const occupied = boxes.filter(b => b.y < y + height + gap && b.bottom + gap > y)
    .map(b => [b.x - gap, b.right + gap]).sort((a, b) => a[0] - b[0]);
  const spans = [];
  let start = 0;
  for (const [left, right] of occupied) {
    if (left > start) spans.push([start, left]);
    start = Math.max(start, right);
  }
  if (start < width) spans.push([start, width]);
  return spans;
}

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

// Fractions are authored once at a desktop reading distance. A continuous
// curve gives small details more of the page on a phone without changing
// their relative sizes or creating jumps at device breakpoints.
function sizeExponent(width) {
  return 1 - .4 * clamp((850 - width) / 440, 0, 1);
}

export function widthFromFraction(fraction, width) {
  return width * Math.pow(clamp(fraction, 0, 1), sizeExponent(width));
}

export function fractionFromWidth(pixels, width) {
  return Math.pow(clamp(pixels / width, 0, 1), 1 / sizeExponent(width));
}

// Reserve the whole one-line number even when its image is narrower than the text.
export function numberWidth(number = '00.00', mediaType = '', labelHeight = 13) {
  const em = labelHeight - 1;
  const playMark = mediaType?.startsWith('video/') ? 1.35 : 0;
  const [project, plate = ''] = number.split('.');
  // The same space works on both sides of plate 100 while dragging to reorder.
  const digits = project.length + Math.max(3, plate.length);
  return Math.ceil(em * (digits * .58 + .34 + playMark));
}

export function plateWidth(item, width) {
  if (Number.isFinite(item.displayWidth) && item.displayWidth > 0) {
    return Math.max(1, Math.round(widthFromFraction(item.displayWidth, width)));
  }
  const scale = scales[item.scale] || scales.medium;
  const variation = randomFor(item.id)();
  const fraction = Math.min(scale.min + variation * (scale.max - scale.min), scale.height * item.width / item.height);
  return Math.max(1, Math.round(Math.min(item.width, widthFromFraction(fraction, width))));
}

export function arrange(items, width, seed, labelHeight, grouped) {
  const boxes = [];
  const pockets = [];
  const base = Math.min(width, 1700);
  let y = 0;
  for (const [i, item] of items.entries()) {
    const rand = randomFor(seed + '/' + item.id);
    const w = plateWidth(item, width);
    const labelWidth = numberWidth(item.number, item.mediaType, labelHeight);
    const occupiedW = Math.min(width, Math.max(w, labelWidth));
    const h = Math.ceil(w * item.height / item.width) + labelHeight;
    const gap = Math.round(clamp(width * (.012 + rand() * .018), 12, 40));
    const previous = boxes[i - 1];
    if (previous) {
      // Small offsets keep the reading order visible without sharing baselines.
      const advance = previous.w * previous.h / width;
      y = Math.round(previous.y + 11 + advance * (.38 + rand() * .56) + rand() * Math.min(base * .035, 36));
    } else y = Math.round(5 + rand() * Math.min(26, width * .025));
    // Leave a local patch of paper for reading before placing the next work.
    // Two notes can use the same patch because only one is visible at a time.
    const pocketW = Math.min(width, Math.round(clamp(width * (.19 + rand() * .14), 108, 260)));
    const chars = [item.project, item.title, item.caption, item.detail, item.credit].filter(Boolean).join(' ').length;
    const pocketH = Math.ceil((5 + chars * 5.8 / Math.max(60, pocketW - 12)) * 14);
    const offsets = [
      {dx:occupiedW + 11, dy:4}, {dx:-pocketW - 11, dy:4},
      {dx:0, dy:h + 10}, {dx:occupiedW-pocketW, dy:h + 10}
    ];
    const obstacles = [...boxes, ...pockets].filter(b => b.bottom + gap > y);
    const candidates = [y, ...new Set(obstacles.map(b => Math.ceil(b.bottom + gap)))].sort((a,b) => a-b);
    let target = rand() * (width - occupiedW);
    const previousItem = items[i - 1];
    if (previous && item.project === previousItem.project && (grouped || item.group === previousItem.group)) {
      // A sequence follows a local centre; a change of study can move across the field.
      const spread = item.group === previousItem.group ? .30 : .90;
      const previousCentre = previous.x + previous.w / 2;
      target = clamp(previousCentre - w / 2 + (rand() - .5) * width * spread, 0, width - occupiedW);
    }
    if (grouped && Number.isFinite(item.anchor)) {
      // A group's anchor gives related studies a common part of the spread.
      const guide = clamp(item.anchor, 0, 1) * (width - occupiedW);
      target = previousItem?.group === item.group ? guide * .63 + target * .37 : guide;
    }
    let chosen;
    for (const top of candidates) {
      const free = clearSpans(width, obstacles, top, h, gap);
      for (const {dx,dy} of offsets) {
        const air = clearSpans(width, boxes, top+dy, pocketH, 9);
        for (const [l,r] of free) for (const [al,ar] of air) {
          const min = Math.ceil(Math.max(l, al - dx));
          const max = Math.floor(Math.min(r - occupiedW, ar - dx - pocketW));
          if (min > max) continue;
          const x = clamp(Math.round(target), min, max);
          const cost = Math.abs(x-target) + (dy > h ? 12 : 0);
          if (!chosen || cost < chosen.cost) chosen = {x,top,dx,dy,cost};
        }
      }
      if (chosen) break;
    }
    const {x,top,dx,dy} = chosen;
    const pocket = {x:x+dx, y:top+dy, right:x+dx+pocketW, bottom:top+dy+pocketH};
    pockets.push(pocket);
    boxes.push({x, y:top, w, h, labelWidth, right:x+occupiedW, bottom:top+h, pocket});
  }
  return boxes;
}

// Typeset each line into the actual free interval at its own vertical position.
// Evaluate the two sides and the foot of the plate to keep its annotation close.
export function placeText(width, anchor, boxes, parts, measure) {
  const gap = 7;
  const lineMax = clamp(width * .46, 125, 262);
  const minWidth = Math.min(46, width);
  const sideY = clamp(anchor.readY ?? anchor.y, anchor.y + 2, anchor.bottom);
  const estimatedHeight = parts.reduce((h, part) =>
    h + part.space + part.leading * Math.max(1, Math.ceil(measure(part, part.text) / lineMax)), 0);
  const starts = [
    {x:anchor.right + gap + 2, y:sideY, direction:1},
    {x:anchor.x - gap - 2, y:sideY, direction:-1},
    {x:anchor.x, y:anchor.bottom + gap + 1, direction:1},
    {x:anchor.right, y:anchor.bottom + gap + 1, direction:-1},
    {x:anchor.x, y:anchor.y - gap - estimatedHeight - 2, direction:1},
    {x:anchor.right, y:anchor.y - gap - estimatedHeight - 2, direction:-1}
  ];
  if (anchor.pocket) starts.unshift({x:anchor.pocket.x, y:anchor.pocket.y, direction:1});
  let best = null;
  for (const start of starts) {
    if (start.x < 0 || start.x > width || start.y < 0) continue;
    let y = Math.ceil(start.y);
    let margin = null;
    let score = Math.abs(start.y - (anchor.readY ?? anchor.y)) * .22;
    const lines = [];
    for (const [pi, part] of parts.entries()) {
      const words = part.text.split(/\s+/);
      let cursor = 0;
      y += part.space;
      while (cursor < words.length) {
        const needed = Math.min(width, Math.max(minWidth, Math.ceil(measure(part, words[cursor])) + 2));
        const spans = clearSpans(width, boxes, y, part.leading, gap)
          .filter(([l,r]) => r-l >= needed);
        if (!spans.length) {
          const ends = boxes.filter(b => b.y < y + part.leading + gap && b.bottom + gap > y)
            .map(b => b.bottom + gap);
          if (!ends.length) break;
          const next = Math.min(...ends);
          score += (next - y) * 8;
          y = Math.ceil(next);
          continue;
        }
        let nearest;
        for (const [l,r] of spans) {
          const cap = Math.min(r-l, lineMax);
          const desired = margin ?? (start.direction < 0 ? start.x - cap : start.x);
          const x = clamp(desired, l, r - needed);
          const widthHere = Math.min(cap, r - x);
          const attachment = start.direction < 0 ? x + widthHere : x;
          const distance = margin === null ? Math.abs(attachment-start.x) : Math.abs(x-margin);
          const cost = distance + Math.max(0, 155-widthHere) * .27;
          if (!nearest || cost < nearest.cost) nearest = {x, widthHere, distance, cost};
        }
        const {x, widthHere, distance} = nearest;
        let end = cursor + 1;
        let phrase = words[cursor];
        while (end < words.length) {
          const extended = phrase + ' ' + words[end];
          if (measure(part, extended) + 2 > widthHere) break;
          phrase = extended;
          end++;
        }
        const first = lines.length === 0;
        score += distance * (first ? 2.5 : 1.1) + part.leading * .8;
        if (first) {
          const beside = x >= anchor.right || x + widthHere <= anchor.x;
          if (beside && y >= anchor.bottom) score += 8;
        }
        lines.push({pi, x:Math.ceil(x), y, text:phrase});
        margin = x;
        cursor = end;
        y += part.leading;
      }
    }
    // Prefer the side the reader can see, especially when tapping near a screen edge.
    if (lines.length && Number.isFinite(anchor.viewTop) && Number.isFinite(anchor.viewBottom)) {
      score += 5 * (Math.max(0, anchor.viewTop - lines[0].y) + Math.max(0, y - anchor.viewBottom));
    }
    if (!best || score < best.score) best = {lines, bottom:y, score};
  }
  return best;
}
