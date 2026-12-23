const DB_NAME = "dvfu-lms-collector-universal";
const DB_VERSION = 1;

export function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("artifacts")) db.createObjectStore("artifacts", { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Не удалось открыть локальное хранилище"));
  });
}

export async function putArtifact(record) {
  const db = await openStore();
  try {
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("artifacts", "readwrite");
      transaction.objectStore("artifacts").put(record);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error ?? new Error("Ошибка записи в локальное хранилище"));
      transaction.onabort = () => reject(transaction.error ?? new Error("Запись в локальное хранилище прервана"));
    });
  } finally { db.close(); }
}

export async function getAllArtifacts() {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction("artifacts", "readonly").objectStore("artifacts").getAll();
      request.onsuccess = () => resolve(request.result ?? []);
      request.onerror = () => reject(request.error ?? new Error("Не удалось прочитать сохранённые материалы"));
    });
  } finally { db.close(); }
}

export async function getArtifact(key) {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction("artifacts", "readonly").objectStore("artifacts").get(key);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error ?? new Error("Не удалось прочитать сохранённый материал"));
    });
  } finally { db.close(); }
}
