import type { Attempt, Lesson, ResearchEntry } from '../types';

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('studyhall', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('lessons', { keyPath: 'id' });
        db.createObjectStore('images');
        db.createObjectStore('attempts', { keyPath: 'id' });
        db.createObjectStore('research', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function run<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return open().then(
    db =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => resolve(req.result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

const imgKey = (lessonId: string, index: number) => lessonId + ':' + index;

export const putLesson = (l: Lesson) =>
  run('lessons', 'readwrite', s => s.put(l));
export const getLesson = (id: string) =>
  run<Lesson | undefined>('lessons', 'readonly', s => s.get(id));
export const listLessons = () =>
  run<Lesson[]>('lessons', 'readonly', s => s.getAll());

export async function deleteLesson(id: string): Promise<void> {
  await run('lessons', 'readwrite', s => s.delete(id));
  await run('images', 'readwrite', s =>
    s.delete(IDBKeyRange.bound(id + ':', id + ':￿'))
  );
}

export const putImage = (lessonId: string, index: number, blob: Blob) =>
  run('images', 'readwrite', s => s.put(blob, imgKey(lessonId, index)));
export const getImage = (lessonId: string, index: number) =>
  run<Blob | undefined>('images', 'readonly', s =>
    s.get(imgKey(lessonId, index))
  );

export const addAttempt = (a: Attempt) =>
  run('attempts', 'readwrite', s => s.put(a));
export const listAttempts = () =>
  run<Attempt[]>('attempts', 'readonly', s => s.getAll());

export const putResearch = (r: ResearchEntry) =>
  run('research', 'readwrite', s => s.put(r));
export const listResearch = () =>
  run<ResearchEntry[]>('research', 'readonly', s => s.getAll());
export const deleteResearch = (id: string) =>
  run('research', 'readwrite', s => s.delete(id));
