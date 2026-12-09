export const now = () => Date.now();
export const fmtTime = (ts) => {
  if (!ts) return '-';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const fmtDate = (ts) => {
  if (!ts) return '-';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
};
export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function sample(arr, n) {
  if (n >= arr.length) return shuffle(arr);
  return shuffle(arr).slice(0, n);
}
export function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
export function normalizeAnswer(raw) {
  if (raw == null) return [];
  let s = String(raw).trim().toUpperCase();
  if (!s) return [];
  s = s.replace(/[\s，,；;、\/|]+/g, '');
  // handle cases like A；C；D；B or ABCD
  const letters = (s.match(/[A-H]/g) || []);
  return Array.from(new Set(letters)).sort();
}
export function sameArray(a = [], b = []) {
  if (a.length !== b.length) return false;
  const aa = [...a].sort().join(',');
  const bb = [...b].sort().join(',');
  return aa === bb;
}

export function sameOrdered(a = [], b = []) {
  if (a.length !== b.length) return false;
  for (let i=0;i<a.length;i++) if (a[i] !== b[i]) return false;
  return true;
}
export function typeLabel(t) {
  return { single: '单选题', multiple: '多选题', judge: '判断题', fill: '填空题', essay: '简答题', indefinite: '不定项' }[t] || t || '未知';
}
export function modeLabel(m) {
  return { random: '随机练习', chapter: '章节练习', wrong: '错题练习', review: '今日复习' }[m] || m || '练习';
}
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function escapeHtml(s='') {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
