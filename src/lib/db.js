import Dexie from 'dexie';

export const db = new Dexie('tixu-db');
db.version(1).stores({
  banks: 'id, name, createdAt, updatedAt',
  questions: 'id, bankId, type, level1, level2, level3, status, [bankId+status], [bankId+level1], [bankId+level2], [bankId+level3], [bankId+type]',
  images: 'id, bankId, hash',
  attempts: '++id, bankId, questionId, createdAt, mode, sessionId, [bankId+questionId], [bankId+createdAt]',
  wrongs: '[bankId+questionId], bankId, questionId, lastWrongAt, mastered',
  sessions: 'id, bankId, createdAt, finishedAt, mode',
  settings: 'key'
});

export const uid = (p = 'id') => `${p}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-6)}`;

export async function getSetting(key, fallback = null) {
  const row = await db.settings.get(key);
  return row ? row.value : fallback;
}
export async function setSetting(key, value) {
  await db.settings.put({ key, value });
}

export async function ensureSeed() {
  const n = await db.banks.count();
  if (n > 0) return;
  // no-op: user imports first bank
}
