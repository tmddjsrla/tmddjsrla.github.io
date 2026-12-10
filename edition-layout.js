import { arrange } from './layout.js?v=6';
export { widthFromFraction, fractionFromWidth } from './layout.js?v=6';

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

// Project and all use the same responsive size for each plate. Only its
// position is seeded by the current view.
export function layoutForView(items, width, scope, labelHeight, seed = scope) {
  if (!Number.isFinite(width) || width <= 0 || !items.length) return [];
  return arrange(items, width, seed, labelHeight, scope !== 'images');
}
