import { isDemoMode } from './view-mode.js';

const container = document.getElementById('approvals');
let loading = false;
const busy = new Set();
// Notes typed on pending cards, kept across the periodic refresh.
const drafts = new Map();

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function refresh() {
  // Redrawing the cards would take the text box away from someone typing.
  if (loading || document.activeElement?.tagName === 'TEXTAREA' && container.contains(document.activeElement)) return;
  loading = true;
  try {
    const response = await fetch('/api/approvals');
    if (!response.ok) throw new Error('결재함을 불러오지 못했습니다.');
    const records = await response.json();
    const cards = records.map(record => {
      const card = element('div', '', 'approval-card');
      card.append(element('strong', record.title));
      const link = element('a', 'PR 보기');
      try {
        const url = new URL(record.pr);
        if (['https:', 'http:'].includes(url.protocol)) link.href = url.href;
      } catch { /* An invalid URL remains plain text. */ }
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      card.append(link, element('span', record.gate.message || { passed: '통과', failed: '실패', stale: '재검증 필요', none: '게이트 없음' }[record.gate.status], `gate ${record.gate.status}`));
      if (record.note) card.append(element('p', record.note));
      const message = element('p', record.status === 'merged' ? '머지됨' : record.error || ({ rejected: '반려됨', approving: '승인 처리 중', pending: '승인 대기', approved: '승인됨', failed: '실패' }[record.status] || record.status));
      card.append(message);
      if (record.decisionNote) card.append(element('p', record.decisionNote, 'decision-note'));
      let noteBox = null;
      if (record.status === 'pending') {
        noteBox = element('textarea', '', 'note-input');
        noteBox.placeholder = '결재 메모 (선택)';
        noteBox.maxLength = 1000;
        noteBox.rows = 2;
        noteBox.value = drafts.get(record.id) || '';
        noteBox.addEventListener('input', () => drafts.set(record.id, noteBox.value));
        card.append(noteBox);
      }
      for (const [action, label] of [['approve', '승인'], ['reject', '반려']]) {
        const button = element('button', label);
        button.disabled = record.status !== 'pending' || busy.has(record.id);
        button.addEventListener('click', async () => {
          busy.add(record.id);
          for (const item of card.querySelectorAll('button')) item.disabled = true;
          try {
            const response = await fetch(`/api/approvals/${encodeURIComponent(record.id)}/${action}`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note: noteBox ? noteBox.value.trim() : '' }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || '결재 처리 실패');
            drafts.delete(record.id);
            noteBox?.blur();
            await refresh();
          } catch (error) { message.textContent = error.message; }
          finally {
            busy.delete(record.id);
            if (record.status === 'pending') for (const item of card.querySelectorAll('button')) item.disabled = false;
          }
        });
        card.append(button);
      }
      return card;
    });
    container.replaceChildren(...(cards.length ? cards : [element('p', '결재 요청이 없습니다.', 'ev')]));
  } catch (error) {
    if (!container.children.length) container.textContent = error.message;
  } finally { loading = false; }
}
if (isDemoMode()) {
  container.replaceChildren(element('p', '데모에서는 실제 결재를 불러오지 않습니다.', 'ev'));
} else {
  refresh();
  setInterval(refresh, 10000);
}
