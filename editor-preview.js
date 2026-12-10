const area = document.getElementById('preview-area');
const frame = document.getElementById('preview-frame');
const wrap = document.getElementById('frame-wrap');
const mobile = new URLSearchParams(location.search).get('width') === '360';
const fieldWidth = mobile ? 360 : 1180;
const requested = location.hash.slice(1);
const scope = /^project\/\d{2}$/.test(requested) ? requested : 'images';
let viewportWidth = fieldWidth;

document.getElementById('preview-device').textContent = (mobile ? '모바일' : '데스크톱') + ' · 도판 영역 ' + fieldWidth + ' px';

function fit() {
  const field = frame.contentDocument?.getElementById('field');
  frame.style.width = viewportWidth + 'px';
  // The public page supplies its own margins and native scrollbar.
  if (field?.clientWidth && field.clientWidth !== fieldWidth) {
    viewportWidth += fieldWidth - field.clientWidth;
    frame.style.width = viewportWidth + 'px';
  }
  const zoom = Math.min(1, area.clientWidth / viewportWidth);
  frame.style.height = Math.ceil(area.clientHeight / zoom) + 'px';
  frame.style.transform = 'scale(' + zoom + ')';
  wrap.style.width = viewportWidth * zoom + 'px';
}

frame.addEventListener('load', () => {
  const field = frame.contentDocument?.getElementById('field');
  if (field) new ResizeObserver(fit).observe(field);
  fit();
});
new ResizeObserver(fit).observe(area);
frame.src = './?preview=1#' + scope;
