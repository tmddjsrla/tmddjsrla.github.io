const filename = 'layout-overrides.json';
const repository = 'tmddjsrla/tmddjsrla.github.io';
const branch = 'main';
const endpoint = 'https://api.github.com/repos/' + repository + '/contents/' + filename;
const draftKey = repository + ':' + branch + ':layout-draft-v1';

export function emptyEdition() {
  return { version: 1, views: {} };
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function onlyKeys(value, names) {
  return isRecord(value) && Object.keys(value).every(key => names.includes(key));
}

function invalid() {
  throw new Error('The layout file does not match the supported version 1 format.');
}

// Stable key order lets us compare documents independently of JSON formatting.
// Empty device and view maps carry no overrides.
function normalized(doc) {
  if (!onlyKeys(doc, ['version', 'views']) || doc.version !== 1 || !isRecord(doc.views)) invalid();
  const clean = emptyEdition();
  for (const scope of Object.keys(doc.views).sort()) {
    const view = doc.views[scope];
    if (!/^(images|project\/\d{2})$/.test(scope) || !onlyKeys(view, ['desktop', 'mobile'])) invalid();
    const devices = {};
    for (const device of Object.keys(view).sort()) {
      const entry = view[device];
      if (!onlyKeys(entry, ['plates']) || !isRecord(entry.plates)) invalid();
      const plates = {};
      for (const id of Object.keys(entry.plates).sort()) {
        const plate = entry.plates[id];
        if (!/^[\p{L}\p{N}][\p{L}\p{N}_.-]*$/u.test(id) ||
            ['constructor', 'prototype'].includes(id) || !onlyKeys(plate, ['x', 'y', 'w'])) invalid();
        const { x, y, w } = plate;
        if (![x, y, w].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 ||
            w > 1 || x + w > 1.000001) invalid();
        plates[id] = { x, y, w };
      }
      if (Object.keys(plates).length) devices[device] = { plates };
    }
    if (Object.keys(devices).length) clean.views[scope] = devices;
  }
  return clean;
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function formatted(doc) {
  return JSON.stringify(doc, null, 2) + '\n';
}

export function clearDraft() {
  try {
    localStorage.removeItem(draftKey);
    return true;
  } catch {
    return false;
  }
}

export function saveDraft(doc, base) {
  const draft = normalized(doc);
  const baseline = normalized(base);
  if (same(draft, baseline)) return clearDraft();
  try {
    localStorage.setItem(draftKey, JSON.stringify({ draft, base: baseline }));
    return true;
  } catch {
    return false;
  }
}

export async function loadEdition() {
  let published = emptyEdition();
  try {
    const response = await fetch('./' + filename, { cache: 'no-store' });
    if (response.ok) published = normalized(await response.json());
  } catch {
    // A missing or unreadable optional layout leaves the automatic arrangement in place.
  }
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey));
    if (saved) {
      const base = normalized(saved.base);
      const draft = normalized(saved.draft);
      return { published, draft, base };
    }
  } catch {
    // Storage may be unavailable, or contain a draft from an interrupted edit.
  }
  return { published, draft: normalized(published), base: normalized(published) };
}

function githubFailure(status) {
  if (status === 401) return new Error('GitHub could not authenticate this token.');
  if (status === 403) return new Error('GitHub denied this request. Check repository Contents access and the API rate limit.');
  return new Error('GitHub could not complete the layout request (HTTP ' + status + ').');
}

function conflict() {
  const error = new Error('Another layout was published after this draft began. Download your draft and reload the published layout before editing again.');
  error.code = 'conflict';
  return error;
}

function validSha(sha) {
  return typeof sha === 'string' && /^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(sha);
}

function githubOptions(token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (token) headers.Authorization = 'Bearer ' + token;
  return { headers, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' };
}

function needsUpdate(desired, baseline, remote) {
  if (same(desired, remote)) return false;
  if (!same(baseline, remote)) throw conflict();
  return true;
}

async function readRemote(options) {
  const response = await fetch(endpoint + '?ref=' + branch, options);
  if (response.status === 404) return { doc: emptyEdition(), sha: null };
  if (!response.ok) throw githubFailure(response.status);
  const file = await response.json();
  if (file.type !== 'file' || file.encoding !== 'base64' || typeof file.content !== 'string' ||
      !validSha(file.sha)) {
    throw new Error('GitHub did not return a readable layout file.');
  }
  const bytes = Uint8Array.from(atob(file.content), char => char.charCodeAt(0));
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  return { doc: normalized(JSON.parse(text)), sha: file.sha };
}

export async function prepareGithubEdit(doc, base) {
  const desired = normalized(doc);
  const baseline = normalized(base);
  const remote = await readRemote(githubOptions());
  if (!needsUpdate(desired, baseline, remote.doc)) return { unchanged: true };
  return {
    unchanged: false,
    text: formatted(desired),
    editUrl: 'https://github.com/' + repository + '/edit/' + branch + '/' + filename
  };
}

export async function publishEdition(doc, base, token) {
  const desired = normalized(doc);
  const baseline = normalized(base);
  const secret = typeof token === 'string' ? token.trim() : '';
  if (!secret || /[^!-~]/.test(secret)) throw new Error('Enter a valid GitHub token to publish.');
  const options = githubOptions(secret);
  const remote = await readRemote(options);
  if (!needsUpdate(desired, baseline, remote.doc)) return { commitUrl: null, unchanged: true };

  const bytes = new TextEncoder().encode(formatted(desired));
  const content = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
  const body = { message: 'Update portfolio layout', branch, content };
  if (remote.sha) body.sha = remote.sha;
  const response = await fetch(endpoint, {
    ...options, headers: { ...options.headers, 'Content-Type': 'application/json' },
    method: 'PUT', body: JSON.stringify(body)
  });
  if (!response.ok) {
    if (response.status === 409 || response.status === 422) {
      // The expected blob may have changed between GET and PUT, including
      // another editor creating this file for the first time.
      const latest = await readRemote(options);
      if (!needsUpdate(desired, baseline, latest.doc)) return { commitUrl: null, unchanged: true };
    }
    throw githubFailure(response.status);
  }
  const result = await response.json();
  if (!validSha(result.commit?.sha)) {
    throw new Error('GitHub did not confirm the commit. Publish again to check the saved layout.');
  }
  return { commitUrl: 'https://github.com/' + repository + '/commit/' + result.commit.sha, unchanged: false };
}

export function downloadEdition(doc) {
  const text = formatted(normalized(doc));
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
