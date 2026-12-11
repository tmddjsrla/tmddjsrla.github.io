const still = 'translate(0px, 0px) scale(1, 1)';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function transformFrom(rect, frame) {
  if (!rect.width || !rect.height || !frame.width || !frame.height) return still;
  return `translate(${rect.left - frame.left}px, ${rect.top - frame.top}px) scale(${rect.width / frame.width}, ${rect.height / frame.height})`;
}

// Keep the same player and playback position when switching between the two views.
function movePlayer(video, parent, before = null) {
  if (parent.moveBefore && video.isConnected && parent.isConnected) {
    parent.moveBefore(video, before);
    return;
  }
  const playing = !video.paused && !video.ended;
  parent.insertBefore(video, before);
  if (playing) video.play().catch(() => {});
}

export function createPlateZoom() {
  const dialog = document.createElement('dialog');
  dialog.className = 'plate-zoom';
  const shade = document.createElement('div');
  shade.className = 'plate-zoom-shade';
  const surface = document.createElement('div');
  surface.className = 'plate-zoom-surface';
  surface.tabIndex = 0;
  surface.setAttribute('role', 'region');
  surface.setAttribute('aria-label', 'Enlarged plate');
  const frame = document.createElement('div');
  frame.className = 'plate-zoom-frame';
  const exit = document.createElement('button');
  exit.className = 'plate-zoom-close';
  exit.type = 'button';
  exit.textContent = 'close';
  exit.setAttribute('aria-label', 'Close enlarged plate');
  surface.append(frame);
  dialog.append(shade, surface, exit);
  document.body.append(dialog);
  let origin, trigger, videoSlot, flight, backdrop, closing = false;
  function sizeForOrigin() {
    if (origin) frame.style.setProperty('--zoom-min-width', origin.getBoundingClientRect().width * 1.45 + 'px');
  }
  const sizeObserver = new ResizeObserver(sizeForOrigin);

  function finish() {
    const video = frame.querySelector('video');
    if (videoSlot?.parentNode && video) {
      movePlayer(video, videoSlot.parentNode, videoSlot);
      videoSlot.remove();
    } else if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    if (dialog.open) dialog.close();
    sizeObserver.disconnect();
    if (flight) flight.onfinish = null;
    flight?.cancel();
    backdrop?.cancel();
    origin?.classList.remove('plate-zoom-origin');
    frame.replaceChildren();
    if (trigger?.isConnected) trigger.focus({preventScroll:true});
    origin = trigger = videoSlot = flight = backdrop = null;
    closing = false;
  }

  function close(immediate = false) {
    if (!dialog.open) return;
    if (immediate || reducedMotion.matches || !origin?.isConnected) return finish();
    if (closing) return;
    closing = true;
    const current = frame.getBoundingClientRect();
    const opacity = getComputedStyle(shade).opacity;
    flight?.cancel();
    backdrop?.cancel();
    const bounds = frame.getBoundingClientRect();
    flight = frame.animate([{transform:transformFrom(current, bounds)},
      {transform:transformFrom(origin.getBoundingClientRect(), bounds)}],
      {duration:245, easing:'cubic-bezier(.35,0,.25,1)', fill:'forwards'});
    backdrop = shade.animate([{opacity}, {opacity:0}], {duration:245, fill:'forwards'});
    flight.onfinish = finish;
  }

  function open(item, anchor, player) {
    if (dialog.open) finish();
    origin = anchor.matches('img') ? anchor : anchor.querySelector('img');
    if (!origin) return;
    trigger = origin.closest('a, button') || anchor;
    const thumb = origin.getBoundingClientRect();
    const title = [item.number, item.title || item.project].filter(Boolean).join(' · ');
    dialog.setAttribute('aria-label', title || 'Enlarged plate');
    frame.style.setProperty('--plate-ratio', String(item.width / item.height || 1));
    sizeForOrigin();
    sizeObserver.observe(origin);
    if (item.mediaType?.startsWith('video/')) {
      if (player?.parentNode) {
        videoSlot = document.createComment('inline player');
        player.before(videoSlot);
        movePlayer(player, frame);
      } else {
        const video = document.createElement('video');
        video.controls = video.playsInline = true;
        video.poster = origin.currentSrc || item.thumb;
        video.src = item.src;
        video.setAttribute('aria-label', title);
        frame.append(video);
      }
    } else {
      const img = document.createElement('img');
      img.alt = item.title || item.project || '';
      img.draggable = false;
      const preview = origin.currentSrc || origin.src;
      const full = new URL(item.src, document.baseURI).href;
      img.src = preview || full;
      frame.append(img);
      if (preview && preview !== full) {
        const original = new Image();
        original.onload = () => { if (img.isConnected) img.src = full; };
        original.src = full;
      }
    }
    origin.classList.add('plate-zoom-origin');
    dialog.showModal();
    surface.scrollTo(0, 0);
    exit.focus({preventScroll:true});
    if (!reducedMotion.matches) {
      const from = transformFrom(thumb, frame.getBoundingClientRect());
      flight = frame.animate([{transform:from}, {transform:still}],
        {duration:350, easing:'cubic-bezier(.2,.75,.2,1)'});
      backdrop = shade.animate([{opacity:0}, {opacity:1}], {duration:300});
    }
  }

  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  dialog.addEventListener('click', event => {
    event.stopPropagation();
    if (!event.target.closest('video')) close();
  });
  return {open, close, get isOpen() { return dialog.open; }};
}
