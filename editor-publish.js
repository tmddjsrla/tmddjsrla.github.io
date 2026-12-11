import { publishEdition } from './edition-store.js?v=10';

export function initPublisher({getDraft, getBase, onSuccess, onBusy = () => {}, onStatus}) {
  const button = document.getElementById('publish-open');
  const report = onStatus || ((text, error = false) => {
    const status = document.getElementById('save-state');
    status.textContent = text;
    status.dataset.error = String(error);
  });
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    onBusy(true);
    report('저장 중…');
    try {
      const edition = await publishEdition(structuredClone(getDraft()), structuredClone(getBase()), report);
      onSuccess(edition);
      report('사이트에 반영됨');
    } catch (error) {
      report(error instanceof TypeError ? '저장 서버와 연결할 수 없습니다. 초안은 이 기기에 남아 있어요.' : error.message, true);
    } finally {
      onBusy(false);
      button.disabled = false;
    }
  });
}
