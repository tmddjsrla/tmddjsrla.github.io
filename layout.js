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

export function arrange(items, width, seed, labelHeight, grouped, measureNoteHeight, viewportHeight) {
  const boxes = [];
  const pockets = [];
  const base = Math.min(width, 1700);
  let y = 0;
  for (const [i, item] of items.entries()) {
    const rand = randomFor(seed + '/' + item.id);
    // Apply the overview reduction after responsive sizing so that a given
    // plate keeps the same overview-to-project ratio at every viewport width.
    const projectWidth = plateWidth(item, width);
    const w = grouped ? projectWidth : Math.max(1, Math.round(projectWidth * .7));
    const labelWidth = numberWidth(item.number, item.mediaType, labelHeight);
    const occupiedW = Math.min(width, Math.max(w, labelWidth));
    const h = Math.ceil(w * item.height / item.width) + labelHeight;
    const gap = Math.round(clamp(width * (.012 + rand() * .018), 12, 40) * (grouped ? 1 : .8));
    const previous = boxes[i - 1];
    if (previous) {
      // Small offsets keep the reading order visible without sharing baselines.
      const advance = previous.w * previous.h / width;
      const offset = advance * (.38 + rand() * .56);
      const step = 11 + rand() * Math.min(base * .035, 36);
      y = Math.round(previous.y + offset + step * (grouped ? 1 : .75));
    } else y = Math.round(5 + rand() * Math.min(26, width * .025));
    // Protect a little space near each plate. In the denser overview the
    // active note can flow into additional free space line by line.
    const pocketW = Math.min(width, Math.round(clamp(width * (.19 + rand() * .14), 108, 260)));
    const chars = [item.project, item.title, item.caption, item.detail, item.credit].filter(Boolean).join(' ').length;
    const estimated = grouped ? Math.ceil((5 + chars * 5.8 / Math.max(60, pocketW - 12)) * 14) : 42;
    const pocketH = measureNoteHeight ? Math.ceil(measureNoteHeight(item, pocketW - 2)) : estimated;
    const tall = measureNoteHeight && h > viewportHeight * .68 && h > w * 1.8 &&
      occupiedW + 11 + pocketW <= width;
    const readingY = Math.round(Math.max(0, (h - pocketH) / 2));
    const offsets = tall ? [{dx:occupiedW + 11, dy:readingY}, {dx:-pocketW - 11, dy:readingY}] : [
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
        const air = clearSpans(width, measureNoteHeight ? obstacles : boxes, top+dy, pocketH, 9);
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

export function mobilePlateWidth(item, width, profile) {
  const authored = plateWidth(item, width);
  const aspect = item.width / item.height;
  // Keep the authored size hierarchy, with a little extra width for
  // landscapes and a separate height limit for long, narrow drawings.
  const aspectScale = clamp(1 + .08 * Math.log2(aspect), .88, 1.18);
  const mobileWidth = Math.min(authored * aspectScale, width * .90, profile.height * .54 * aspect);
  return Math.max(1, Math.round(authored + (mobileWidth - authored) * profile.strength));
}

// Move a plate and its annotation as one piece. Separate works that share a
// horizontal lane while allowing works in different lanes to sit side by side.
export function spaceGallery(boxes, items, width, height, grouped) {
  const horizontalGap = clamp(width * .012, 6, 9);
  const baseGap = clamp(Math.min(width, height) * .089, 28, 72);
  const occupied = [];
  let previousTop = 0;
  let studyBreaks = 0;
  return boxes.map((box, i) => {
    const note = box.pocket;
    const parts = note ? [box, note] : [box];
    const longNoteGap = note ? clamp((note.bottom - note.y) * .14, 0, 36) : 0;
    const space = baseGap + longNoteGap;
    const changesStudy = grouped && i && items[i].group !== items[i - 1].group;
    if (changesStudy) studyBreaks += baseGap * .38;
    const desiredTop = box.y * 1.16 + studyBreaks;
    const minimumTop = i ? previousTop + Math.min(12, Math.max(0, box.y - boxes[i - 1].y)) : 0;
    let dy = Math.ceil(Math.max(desiredTop, minimumTop) - box.y);
    const intervals = [];
    for (const part of parts) {
      for (const other of occupied) {
        if (part.x >= other.right + horizontalGap || part.right <= other.x - horizontalGap) continue;
        const gap = Math.max(space, other.space);
        const from = other.y - gap - part.bottom;
        const to = other.bottom + gap - part.y;
        if (to > dy) intervals.push([from, to]);
      }
    }
    intervals.sort((a, b) => a[0] - b[0]);
    for (const [from, to] of intervals) {
      if (from >= dy) break;
      if (to > dy) dy = Math.ceil(to);
    }
    const moved = {...box, y:box.y + dy, bottom:box.bottom + dy};
    occupied.push({x:box.x, right:box.right, y:moved.y, bottom:moved.bottom, space});
    if (note) {
      moved.pocket = {...note, y:note.y + dy, bottom:note.bottom + dy};
      occupied.push({...moved.pocket, space});
    }
    previousTop = moved.y;
    return moved;
  });
}

// Deal a shuffled set of horizontal bands before repeating any band. The
// continuous target inside each band leaves consecutive groups off-grid.
function mobileTargets(seed) {
  const rand = randomFor(seed + '/field');
  let bands = [];
  return () => {
    if (!bands.length) {
      bands = [0, 1, 2, 3, 4];
      for (let i = bands.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [bands[i], bands[j]] = [bands[j], bands[i]];
      }
    }
    const band = bands.pop();
    const edges = [[0,.11],[.14,.35],[.37,.63],[.65,.86],[.89,1]];
    const [left, right] = edges[band];
    return left + rand() * (right-left);
  };
}

function placeReadingPair(width, occupied, target, y, used, h, noteW, noteH, gap, edge, tall = false) {
  const align = Math.round((h - noteH) * .5);
  const offsets = tall ? [[used + gap, align], [-noteW - gap, align]] : [
    [used + gap, 0], [-noteW - gap, 0],
    [used + gap, align], [-noteW - gap, align],
    [0, h + gap], [used - noteW, h + gap], [Math.round((used-noteW)/2), h + gap]
  ];
  // Both the image and the reading area must remain free on a small
  // screen. Try the requested lateral position farther down if the first
  // available row would repeatedly force the work against the same edge.
  const near = occupied.filter(b => b.bottom + gap > y + Math.min(0, align));
  const after = near.map(b => Math.ceil(b.bottom + gap - (tall ? Math.min(0, align) : 0)));
  const tops = [...new Set([y, ...after.filter(top=>top>y)])].sort((a,b) => a-b);
  let chosen;
  for (const top of tops) {
    const descent = (top - y) * .65;
    if (chosen && descent > chosen.cost) break;
    const free = clearSpans(width, near, top, h, gap);
    const alongside = clearSpans(width, near, top, noteH, gap);
    const centred = clearSpans(width, near, top + align, noteH, gap);
    const below = clearSpans(width, near, top + h + gap, noteH, gap);
    for (const [dx,dy] of offsets) {
      if (top + dy < 0) continue;
      const air = dy === 0 ? alongside : dy === align ? centred : below;
      for (const [l,r] of free) for (const [al,ar] of air) {
        const min = Math.ceil(Math.max(edge, l, edge - dx, al - dx));
        const max = Math.floor(Math.min(width-edge-used, r-used, width-edge-dx-noteW, ar-dx-noteW));
        if (min > max) continue;
        const x = clamp(target, min, max);
        const cost = descent + Math.abs(x-target) * 1.7 + (dy > h ? 8 : 0);
        if (!chosen || cost < chosen.cost) chosen = {x, top, dx, dy, cost};
      }
    }
  }
  if (!chosen) {
    // A full-width plate may leave no side interval. Below all current
    // content even a wide plate can share its x range with a note below it.
    const top = Math.ceil(occupied.reduce((end, b) => Math.max(end, b.bottom+gap), y));
    const x = clamp(target, edge, Math.max(edge, width-edge-used));
    chosen = {x, top, dx:clamp(x, edge, Math.max(edge, width-edge-noteW))-x, dy:h+gap};
  }
  const {x,top,dx,dy} = chosen;
  const px = Math.ceil(x+dx), py = Math.ceil(top+dy);
  return {x, top, pocket:{x:px, y:py, right:px+noteW, bottom:py+noteH}};
}

// First try to fit the note around the saved plate, with its actual type
// measurements. The nearest free column can start at an obstruction's edge,
// not necessarily on the baseline of the image.
function fixedPocket(width, box, obstacles, shapes, tall, viewportHeight) {
  const gap = 7, reach = clamp(width * .07, 18, 48);
  let best;
  for (const {w,h} of shapes) {
    const middle = box.y + box.h / 2 - Math.min(h / 2, viewportHeight * .19);
    const ideal = tall ? middle : box.y;
    const tops = new Set([ideal, middle, box.y, box.bottom-h, box.bottom+gap, box.y-h-gap]);
    const nearby = obstacles.filter(b => b.y <= box.bottom + reach + h && b.bottom >= box.y - reach - h);
    for (const b of nearby) {
      tops.add(b.bottom + gap);
      tops.add(b.y - gap - h);
    }
    for (const top of tops) {
      const y = Math.ceil(top);
      if (y < 0 || (tall && Math.abs(y-ideal) > viewportHeight * .18)) continue;
      const dy = Math.max(0, y-box.bottom, box.y-y-h);
      if (dy > reach) continue;
      for (const [left,right] of clearSpans(width, nearby, y, h, gap)) {
        const l = Math.ceil(left), r = Math.floor(right)-w;
        if (l > r) continue;
        const x = clamp(Math.round(box.x), l, r);
        const distance = Math.hypot(Math.max(0, x-box.right, box.x-x-w), dy);
        if (distance > reach) continue;
        const score = distance + Math.abs(y-ideal)*.23 + Math.abs(x-box.x)*.04 + h*.17;
        if (!best || score < best.score) best = {x, y, right:x+w, bottom:y+h, score};
      }
    }
  }
  return best;
}

export function reserveProjectNotes(items, targets, width, profile) {
  const arranged = [], occupied = [];
  for (const [i, target] of targets.entries()) {
    const used = Math.min(width, Math.max(target.w, target.labelWidth || 0));
    const noteW = Math.min(width, Math.round(clamp(width*.45, 124, 246)));
    const widths = [...new Set([noteW, Math.max(Math.min(width, 92), Math.round(noteW * .76))])];
    const shapes = widths.map(w => ({w, h:Math.ceil(profile.measureNoteHeight(items[i], Math.max(1,w-2)))}));
    const tall = target.h > profile.height*.68 && target.h > target.w*1.8 && used+7+shapes.at(-1).w <= width;
    const previous = arranged.at(-1);
    const inOrder = !previous || target.y > previous.y || (target.y === previous.y && target.x >= previous.x);
    let box;
    if (inOrder && !occupied.some(b => target.x < b.right+5 && target.right+5 > b.x &&
        target.y < b.bottom+5 && target.bottom+5 > b.y)) {
      // Protect the next authored positions before considering a space that
      // would require moving a later plate.
      const fixed = [...occupied, target];
      const pocket = fixedPocket(width, target, fixed.concat(targets.slice(i+1)), shapes, tall, profile.height) ||
        fixedPocket(width, target, fixed, shapes, tall, profile.height);
      if (pocket) box = {...target, pocket};
    }
    if (!box) {
      const y = Math.max(target.y, previous ? previous.y+1 : 0);
      const shape = tall ? shapes.find(s => used+7+s.w <= width) : shapes[0];
      const {x, top, pocket} = placeReadingPair(width, occupied, target.x, y, used, target.h,
        shape.w, shape.h, 7, 0, tall);
      box = {...target, x, y:top, right:x+used, bottom:top+target.h, pocket};
    }
    arranged.push(box);
    occupied.push(box, box.pocket);
  }
  return arranged;
}

export function arrangeMobileGallery(items, width, seed, labelHeight, grouped, profile) {
  const boxes = [], occupied = [];
  const targetFor = mobileTargets(seed);
  const edge = Math.min(Math.round(width * .12), Math.round(clamp(width * .023, 5, 15)));
  const inner = width - 2 * edge;
  let previousGroup;
  for (const item of items) {
    const rand = randomFor(seed + '/' + item.id);
    const preferred = mobilePlateWidth(item, width, profile);
    const w = Math.min(inner, grouped ? preferred : Math.max(1, Math.round(preferred * .7)));
    const h = Math.ceil(w * item.height / item.width) + labelHeight;
    const labelWidth = numberWidth(item.number, item.mediaType, labelHeight);
    const used = Math.min(inner, Math.max(labelWidth, w));
    const noteW = Math.min(inner, Math.round(clamp(width * (.42 + rand() * .045), 118, 230)));
    const chars = [item.project, item.title, item.caption, item.detail, item.credit].filter(Boolean).join(' ').length;
    const estimated = 14 * (5 + Math.ceil(chars * 5.5 / noteW));
    const noteH = Math.ceil(profile.measureNoteHeight?.(item, Math.max(1, noteW - 2)) || estimated);
    const gap = Math.round(clamp(width * .03, 9, 18));
    let target = targetFor();
    if (grouped && Number.isFinite(item.anchor)) {
      // Use a target for the centre of the image itself. Interpolating its
      // left edge towards a group anchor compresses wider works into the
      // middle of a phone display twice: first by the anchor and then by
      // the width of the plate. Keep a modest bias for related studies.
      const centre = .13 + .74 * target + (clamp(item.anchor, 0, 1)-.5) * .27;
      target = clamp(width * centre - w / 2, edge, width - edge - used);
    } else {
      target = edge + target * (inner - used);
    }
    const related = grouped && previousGroup === item.group;
    const rhythm = Math.min(width, 490) * ((related ? .07 : .12) + rand() * .12);
    const previous = boxes.at(-1);
    const y = previous ? Math.round(previous.y + rhythm) :
      Math.round(Math.min(width, 490) * ((grouped ? .035 : .12) + rand() * .11));
    const {x, top, pocket} = placeReadingPair(width, occupied, Math.round(target), y, used, h, noteW, noteH, gap, edge);
    const box = {x, y:top, w, h, labelWidth, right:x+used, bottom:top+h, pocket};
    boxes.push(box);
    occupied.push(box, pocket);
    previousGroup = item.group;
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
