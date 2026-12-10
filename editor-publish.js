import { prepareGithubEdit, publishEdition, downloadEdition, clearDraft } from './edition-store.js';

export function initPublisher({ getDraft, getBase, onSuccess }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'publish-dialog';
  dialog.setAttribute('aria-labelledby', 'publish-title');
  dialog.innerHTML = `
    <div class="publish-heading"><h2 id="publish-title">공개 반영</h2><button type="button" data-action="close">닫기</button></div>
    <p>이 배치를 방문자에게도 보여주려면 포트폴리오 소유 계정으로 저장하세요.</p>
    <div class="publish-steps">
      <button type="button" data-action="copy" disabled>1. 배치 복사</button>
      <a data-action="github" target="_blank" rel="noopener" hidden>2. GitHub에서 저장 ↗</a>
    </div>
    <p class="publish-help">GitHub 편집 창에서 기존 내용을 모두 선택하고 붙여 넣은 뒤 <span lang="en">Commit changes</span>를 누르세요.</p>
    <textarea aria-label="복사할 배치" rows="4" readonly hidden></textarea>
    <p role="status" data-status></p>
    <button type="button" data-action="check" hidden>반영 확인</button>
    <button type="button" data-action="latest" hidden>초안 백업 후 최신 배치 열기</button>
    <details class="direct-publish"><summary>편집기에서 바로 저장</summary>
      <p>이 저장소의 <span lang="en">Contents · Read and write</span> 권한을 가진 토큰을 사용합니다. 입력값은 이번 저장에만 사용됩니다.</p>
      <a href="https://github.com/settings/personal-access-tokens/new?name=Portfolio+layout&amp;target_name=tmddjsrla&amp;contents=write" target="_blank" rel="noopener noreferrer">GitHub에서 토큰 만들기 ↗</a>
      <p class="publish-help">저장소 선택에서 <span lang="en">Only select repositories → tmddjsrla.github.io</span>를 선택하세요.</p>
      <label>GitHub 토큰<input type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <button type="button" data-action="direct">공개 배치 저장</button>
    </details>
    <button type="button" data-action="download">배치 파일 내려받기</button>`;
  document.body.append(dialog);
  const control = name => dialog.querySelector('[data-action="' + name + '"]');
  const status = dialog.querySelector('[data-status]');
  const textarea = dialog.querySelector('textarea');
  const token = dialog.querySelector('input');
  let editing, baseline, prepared, version = 0, busy = false;
  function report(text, failed = false) {
    status.textContent = text;
    status.classList.toggle('failed', failed);
  }
  function failure(error) {
    control('latest').hidden = error.code !== 'conflict';
    if (error.code === 'conflict') {
      control('copy').disabled = true;
      control('github').hidden = true;
      report('다른 곳에서 먼저 공개 배치를 바꿨어요. 초안을 백업하고 최신 배치에서 다시 편집하세요.', true);
    } else {
      report('GitHub와 연결하지 못했어요. 인터넷 연결과 저장소 권한을 확인하고 다시 시도하세요.', true);
    }
  }
  function complete(text) {
    onSuccess(structuredClone(editing));
    control('copy').disabled = true;
    control('github').hidden = true;
    control('check').hidden = true;
    control('direct').disabled = true;
    textarea.hidden = true;
    token.value = '';
    report(text);
  }
  async function check(afterEdit = false) {
    const request = ++version;
    try {
      const result = await prepareGithubEdit(editing, baseline);
      if (request !== version || !dialog.open) return;
      if (result.unchanged) return complete('저장소의 공개 배치와 같습니다. 방금 저장했다면 사이트 배포까지 잠시 걸릴 수 있어요.');
      prepared = result;
      control('copy').disabled = false;
      control('github').href = result.editUrl;
      control('github').hidden = false;
      report(afterEdit ? '저장소에 아직 이 배치가 없습니다. GitHub에서 저장을 마친 뒤 다시 확인하세요.' : '');
    } catch (error) {
      if (request === version && dialog.open) failure(error);
    }
  }
  document.getElementById('publish-open').addEventListener('click', () => {
    editing = structuredClone(getDraft());
    baseline = structuredClone(getBase());
    prepared = null;
    control('copy').disabled = true;
    control('direct').disabled = false;
    control('github').hidden = true;
    control('latest').hidden = true;
    control('check').hidden = false;
    textarea.hidden = true;
    token.value = '';
    dialog.querySelector('details').open = false;
    report('현재 공개 배치를 확인하는 중…');
    dialog.showModal();
    check();
  });
  control('close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => { version++; token.value = ''; textarea.value = ''; });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  control('copy').onclick = async () => {
    if (!prepared) return;
    try {
      await navigator.clipboard.writeText(prepared.text);
      report('복사했습니다. GitHub 편집 창에 붙여 넣으세요.');
    } catch {
      textarea.value = prepared.text;
      textarea.hidden = false;
      textarea.focus();
      textarea.select();
      report('선택된 배치를 복사한 뒤 GitHub 편집 창에 붙여 넣으세요.');
    }
  };
  control('check').onclick = () => check(true);
  control('download').onclick = () => downloadEdition(editing);
  control('latest').onclick = () => {
    downloadEdition(editing);
    if (clearDraft()) location.reload();
    else report('이 브라우저에서 초안을 비울 수 없습니다.', true);
  };
  control('direct').onclick = async () => {
    if (!token.value.trim()) { token.focus(); return; }
    busy = true;
    ++version;
    const secret = token.value;
    token.value = '';
    control('direct').disabled = true;
    control('close').disabled = true;
    control('check').disabled = true;
    report('GitHub에 저장 중…');
    try {
      await publishEdition(editing, baseline, secret);
      complete('저장했습니다. 사이트 배포가 끝나면 방문자에게 새 배치가 보입니다.');
    } catch (error) {
      failure(error);
      control('direct').disabled = false;
    } finally {
      control('check').disabled = false;
      control('close').disabled = false;
      busy = false;
    }
  };
}
