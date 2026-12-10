// Plate sizes describe the reading distance of the work itself.
const scales = {
  tiny:   { desktop: [.060, .095], mobile: [.16, .23], height: .20 },
  small:  { desktop: [.11, .17],   mobile: [.28, .40], height: .29 },
  medium: { desktop: [.20, .29],   mobile: [.41, .58], height: .41 },
  large:  { desktop: [.31, .42],   mobile: [.59, .77], height: .52 },
  wide:   { desktop: [.48, .62],   mobile: [.80, .96], height: .65 }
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

export function arrange(items, width, seed, labelHeight, grouped) {
  const boxes = [];
  const pockets = [];
  const base = Math.min(width, 1700);
  const smallScreen = clamp((850 - width) / 440, 0, 1);
  let y = 0;
  for (const [i, item] of items.entries()) {
    const rand = randomFor(seed + '/' + item.id);
    const scale = scales[item.scale] || scales.medium;
    const variation = rand();
    const desktop = scale.desktop[0] + variation * (scale.desktop[1] - scale.desktop[0]);
    const mobile = scale.mobile[0] + variation * (scale.mobile[1] - scale.mobile[0]);
    const ratio = item.width / item.height;
    const heightLimit = Math.max(185, base * (scale.height + .55 * smallScreen));
    const w = Math.max(1, Math.round(Math.min(item.width, base * (desktop + (mobile - desktop) * smallScreen), heightLimit * ratio, width)));
    const h = Math.ceil(w / ratio) + labelHeight;
    const gap = Math.round(clamp(width * (.012 + rand() * .018), 12, 40));
    const previous = boxes[i - 1];
    if (previous) {
      // Small offsets keep the reading order visible without sharing baselines.
      const advance = previous.w * previous.h / width;
      y = Math.round(previous.y + 11 + advance * (.38 + rand() * .56) + rand() * Math.min(base * .035, 36));
    } else y = Math.round(5 + rand() * Math.min(26, width * .025));
    // Leave a local patch of paper for reading before placing the next work.
    // Two notes can use the same patch because only one is visible at a time.
    const pocketW = Math.min(width, Math.round(clamp(width * (.22 + rand() * .21), 148, 348)));
    const chars = [item.project, item.title, item.caption, item.detail, item.credit].filter(Boolean).join(' ').length;
    const pocketH = Math.ceil((6 + chars * 6.5 / Math.max(60, pocketW - 24)) * 15);
    const offsets = [
      {dx:w + 11, dy:4}, {dx:-pocketW - 11, dy:4},
      {dx:0, dy:h + 10}, {dx:w-pocketW, dy:h + 10}
    ];
    const obstacles = [...boxes, ...pockets].filter(b => b.bottom + gap > y);
    const candidates = [y, ...new Set(obstacles.map(b => Math.ceil(b.bottom + gap)))].sort((a,b) => a-b);
    let target = rand() * (width - w);
    if (grouped && previous && item.group === items[i - 1].group) {
      target = clamp(previous.x + (previous.w - w) / 2 + (rand() - .5) * width * .6, 0, width - w);
    }
    let chosen;
    for (const top of candidates) {
      const free = clearSpans(width, obstacles, top, h, gap);
      for (const {dx,dy} of offsets) {
        const air = clearSpans(width, boxes, top+dy, pocketH, 9);
        for (const [l,r] of free) for (const [al,ar] of air) {
          const min = Math.ceil(Math.max(l, al - dx));
          const max = Math.floor(Math.min(r - w, ar - dx - pocketW));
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
    boxes.push({x, y:top, w, h, right:x+w, bottom:top+h, pocket});
  }
  return boxes;
}

// Typeset each line into the actual free interval at its own vertical position.
// Evaluate the two sides and the foot of the plate to keep its annotation close.
export function placeText(width, anchor, boxes, parts, measure) {
  const gap = 7;
  const lineMax = clamp(width * .44, 190, 485);
  const minWidth = Math.min(85, width);
  const sideY = anchor.y + Math.min(18, anchor.h * .08);
  const starts = [
    {x:anchor.right + gap + 2, y:sideY, direction:1},
    {x:anchor.x - gap - 2, y:sideY, direction:-1},
    {x:anchor.x, y:anchor.bottom + gap + 1, direction:1},
    {x:anchor.right, y:anchor.bottom + gap + 1, direction:-1}
  ];
  // A note near the top of a tall plate should stay inside the visible viewport.
  if (anchor.readY > sideY + 20) {
    starts.unshift(...starts.slice(0,2).map(s => ({...s, y:anchor.readY})));
  }
  if (anchor.pocket) starts.unshift({x:anchor.pocket.x, y:anchor.pocket.y, direction:1});
  let best = null;
  for (const start of starts) {
    if (start.x < 0 || start.x > width) continue;
    let y = Math.ceil(start.y);
    let margin = null;
    let score = Math.abs(start.y - (anchor.readY ?? anchor.y)) * .22;
    const lines = [];
    for (const [pi, part] of parts.entries()) {
      const words = part.text.split(/\s+/);
      let cursor = 0;
      y += part.space;
      while (cursor < words.length) {
        const needed = Math.max(minWidth, Math.ceil(measure(part, words[cursor])) + 2);
        const spans = clearSpans(width, boxes, y, part.leading, gap)
          .filter(([l,r]) => r-l >= needed);
        if (!spans.length) {
          const ends = boxes.filter(b => b.y < y + part.leading + gap && b.bottom + gap > y)
            .map(b => b.bottom + gap);
          if (!ends.length) return best;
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
          if (anchor.readY) score += Math.max(0, anchor.readY - y) * 1.6;
        }
        lines.push({pi, x:Math.ceil(x), y, text:phrase});
        margin = x;
        cursor = end;
        y += part.leading;
      }
    }
    if (!best || score < best.score) best = {lines, bottom:y, score};
  }
  return best;
}
