/** Renames localStorage keys saved while the app was called Kitdeck (`kitdeck.*` → `reynr.*`). */
export function migrateStorageKeys(storage: Storage): void {
  const oldKeys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(
    (key): key is string => key?.startsWith("kitdeck.") ?? false
  );
  for (const oldKey of oldKeys) {
    const newKey = oldKey.replace(/^kitdeck\./, "reynr.");
    const value = storage.getItem(oldKey);
    if (value !== null && storage.getItem(newKey) === null) storage.setItem(newKey, value);
    storage.removeItem(oldKey);
  }
}

try {
  if (typeof localStorage !== "undefined") migrateStorageKeys(localStorage);
} catch {
  // Storage unavailable: start with defaults
}
