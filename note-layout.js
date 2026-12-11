const gap = 5;
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
const contains = (a, b) => a.x <= b.x && a.y <= b.y && a.right >= b.right && a.bottom >= b.bottom;

// Maximal empty rectangles can overlap each other. Reserving a plate or a
// note splits the rectangles it crosses and discards any contained fragments.
function reserve(spaces, box, minWidth) {
  const left = Math.floor(box.x - gap);
  const right = Math.ceil(box.right + gap);
  const top = Math.floor(box.y - gap);
  const bottom = Math.ceil(box.bottom + gap);
  const kept = [], cut = [];
  for (const s of spaces) {
    if (left >= s.right || right <= s.x || top >= s.bottom || bottom <= s.y) {
      kept.push(s);
      continue;
    }
    if (left - s.x >= minWidth) cut.push({...s, right:left});
    if (s.right - right >= minWidth) cut.push({...s, x:right});
    if (top - s.y >= 1) cut.push({...s, bottom:top});
    if (s.bottom - bottom >= 1) cut.push({...s, y:bottom});
  }
  for (const c of cut) {
    if (kept.some(s => contains(s, c))) continue;
    for (let j = kept.length - 1; j >= 0; j--) {
      if (contains(c, kept[j])) kept.splice(j, 1);
    }
    kept.push(c);
  }
  return kept;
}

// Store each line's measured ink width separately from the width of its column.
// A cropped preview, a hover or a selection never participates in this layout.
function wrap(parts, width, measure) {
  const lines = [];
  let y = 0;
  for (const [pi, part] of parts.entries()) {
    const first = lines.length;
    const words = part.text.trim().split(/\s+/);
    if (!words[0]) continue;
    y += part.space || 0;
    let line = '', used = 0;
    const pixels = str => Math.ceil(measure(part, str)) + 1;
    function emit() {
      lines.push({pi, text:line, y, right:used, bottom:y+part.leading});
      y += part.leading;
      line = '';
      used = 0;
    }
    for (const word of words) {
      const phrase = line ? line + ' ' + word : word;
      const size = pixels(phrase);
      if (size <= width) { line = phrase; used = size; continue; }
      if (line) emit();
      const wordWidth = pixels(word);
      if (wordWidth <= width) { line = word; used = wordWidth; continue; }
      // Long filenames and compound words may exceed a whole column.
      for (const char of word) {
        const next = pixels(line + char);
        if (line && next > width) emit();
        used = line ? next : pixels(char);
        line += char;
      }
    }
    if (line) emit();
    if (part.maxLines && lines.length - first > part.maxLines) {
      lines.length = first + part.maxLines;
      const last = lines.at(-1);
      let text = last.text;
      while (text && pixels(text + '…') > width) {
        const space = text.lastIndexOf(' ');
        text = space < 0 ? Array.from(text).slice(0, -1).join('') : text.slice(0, space);
      }
      last.text = text + '…';
      last.right = pixels(last.text);
      y = last.bottom;
    }
  }
  return {lines, w:lines.reduce((widest, line) => Math.max(widest, line.right), 0), h:y};
}

// Usable text width, in CSS pixels. The caller can reserve this height beside
// a plate while arranging a crowded gallery.
export function measureNoteHeight(parts, width, measure) {
  return wrap(parts, Math.max(1, Math.floor(width)), measure).h;
}

function noteAt(shape, x, y) {
  return {x, y, right:x+shape.w, bottom:y+shape.h, lines:shape.lines.map(line => ({
    ...line, x, y:y+line.y, right:x+line.right, bottom:y+line.bottom
  }))};
}

function closeTo(a, b) {
  return a.x < b.right + gap && a.right > b.x - gap &&
    a.y < b.bottom + gap && a.bottom > b.y - gap;
}

export function planFieldNotes(width, boxes, partsByIndex, measure) {
  if (!(width > 0)) return boxes.map(() => ({lines:[], bottom:0}));
  const maxWidth = Math.min(width, clamp(Math.round(width * .53), 205, 275));
  const minWidth = Math.min(width, 84);
  const widths = [...new Set([maxWidth, 224, 192, 164, 142, 120, 100, minWidth]
    .filter(w => w >= minWidth && w <= maxWidth))].sort((a,b) => b-a);
  // Honour the spaces explicitly reserved during plate layout before one
  // note can borrow another plate's space. Authored positions can arrive
  // without pockets; the free-rectangle search below covers those too.
  const claims = [];
  const pocketNotes = boxes.map((box, i) => {
    const p = box.pocket;
    if (!p || !partsByIndex[i]?.length) return;
    const x = Math.ceil(p.x), y = Math.ceil(p.y);
    const available = Math.floor(p.right) - x - 2;
    if (available < minWidth) return;
    const shape = wrap(partsByIndex[i], available, measure);
    if (!shape.lines.length || y + shape.h > p.bottom || shape.w > available) return;
    const note = noteAt(shape, x, y);
    if (x < 0 || y < 0 || note.right > width || boxes.some(b => closeTo(note,b)) ||
        claims.some(b => closeTo(note,b))) return;
    claims.push(note);
    return note;
  });
  if (claims.length === boxes.length) return pocketNotes;
  let spaces = [{x:0, y:0, right:Math.floor(width), bottom:Infinity}];
  for (const obstacle of [...boxes, ...claims]) spaces = reserve(spaces, obstacle, minWidth);

  return boxes.map((box, i) => {
    if (pocketNotes[i]) return pocketNotes[i];
    const shapes = new Map();
    const parts = partsByIndex[i];
    if (!parts?.some(part => part.text?.trim())) return {lines:[], bottom:box.y};
    let best;
    for (const s of spaces) {
      const dx = Math.max(s.x - box.right, box.x - s.right, 0);
      const dy = Math.max(s.y - box.bottom, box.y - s.bottom, 0);
      if (best && Math.hypot(dx,dy) > best.cost) continue;
      // Choose the broadest column this free space admits. A narrower
      // column is only needed when the available span is itself narrower.
      const w = widths.find(candidate => candidate <= s.right - s.x);
      if (!w) continue;
      if (!shapes.has(w)) shapes.set(w, wrap(parts, w, measure));
      const shape = shapes.get(w);
      if (shape.h > s.bottom - s.y || shape.w > s.right - s.x) continue;
      const x = clamp(Math.round(box.x), s.x, s.right-shape.w);
      const y = clamp(Math.round(box.y + 2), s.y, s.bottom-shape.h);
      const horizontal = Math.max(x - box.right, box.x - x - shape.w, 0);
      const vertical = Math.max(y - box.bottom, box.y - y - shape.h, 0);
      const cost = Math.hypot(horizontal,vertical) + Math.abs(y-box.y)*.18 +
        Math.abs(x-box.x)*.045 + shape.h*.11;
      if (!best || cost < best.cost) best = {x, y, shape, cost};
    }
    // There is always a full-width open rectangle below the last plate.
    const {x, y, shape} = best;
    const right = x+shape.w, bottom = y+shape.h;
    spaces = reserve(spaces, {x,y,right,bottom}, minWidth);
    return noteAt(shape, x, y);
  });
}
