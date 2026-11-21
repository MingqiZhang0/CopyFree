'use strict';

// Page records and the session header commit in one transaction. Legacy
// chrome.storage.local records are read until the first successful write.
const CopyFreeStore = (() => {
  let opening;
  const revisions = new WeakMap();

  function database() {
    if (!opening) {
      opening = new Promise((resolve, reject) => {
        const request = indexedDB.open('CopyFree reading records', 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore('sessions');
          request.result.createObjectStore('pages');
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }).catch(error => {
        opening = undefined;
        throw error;
      });
    }
    return opening;
  }

  async function load(key) {
    const db = await database();
    const tx = db.transaction(['sessions', 'pages']);
    const header = tx.objectStore('sessions').get(key);
    const rows = tx.objectStore('pages').getAll(IDBKeyRange.bound([key, 0], [key, Infinity]));
    const record = await new Promise((resolve, reject) => {
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => resolve(header.result);
    });
    if (!record) return (await chrome.storage.local.get(key))[key];
    if (rows.result.length !== record.count) throw new Error('本地记录缺页');
    revisions.set(rows.result, record.revision);
    return {...record.metadata, pages: rows.result};
  }

  async function write(key, previous, next) {
    const db = await database();
    const tx = db.transaction(['sessions', 'pages'], 'readwrite', {durability: 'strict'});
    const headers = tx.objectStore('sessions');
    const pages = tx.objectStore('pages');
    const expected = revisions.get(previous.pages) ?? 0;
    const read = headers.get(key);
    let failure;
    read.onsuccess = () => {
      const current = read.result;
      try {
        if ((current?.revision ?? 0) !== expected) {
          throw new Error('记录已在另一个窗口更新，请重新打开弹窗');
        }
        const {pages: updated, ...metadata} = next;
        for (let i = 0; i < updated.length; i++) {
          if (!current || previous.pages[i] !== updated[i]) pages.put(updated[i], [key, i]);
        }
        for (let i = updated.length; i < (current?.count ?? 0); i++) pages.delete([key, i]);
        headers.put({revision: expected + 1, count: updated.length, metadata}, key);
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    await new Promise((resolve, reject) => {
      tx.onabort = () => reject(failure || tx.error || new Error('本地保存已取消'));
      tx.oncomplete = resolve;
    });
    revisions.set(next.pages, expected + 1);
    // The IndexedDB header is authoritative even for an empty session.
    // Cleanup after commit is best-effort so reopening cannot resurrect old data.
    if (!expected) chrome.storage.local.remove(key).catch(() => {});
  }

  return Object.freeze({load, write});
})();
