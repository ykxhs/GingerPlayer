const STORAGE_KEY = 'gingerPlayerState';
let memoryState = null;

export async function loadState(fallbackState) {
  const storage = getChromeStorage();
  if (!storage) return normalizeStoredState(memoryState, fallbackState);

  try {
    const result = await storage.get(STORAGE_KEY);
    return normalizeStoredState(result[STORAGE_KEY], fallbackState);
  } catch {
    return normalizeStoredState(memoryState, fallbackState);
  }
}

export async function saveState(state) {
  memoryState = state;
  const storage = getChromeStorage();
  if (!storage) return;

  try {
    await storage.set({ [STORAGE_KEY]: state });
  } catch {
    // Keep the in-memory copy when Chrome storage is temporarily unavailable.
  }
}

export function subscribeState(callback, fallbackState = null) {
  const changes = globalThis.chrome?.storage?.onChanged;
  if (!changes?.addListener) return () => {};

  const listener = (changesByKey, areaName) => {
    if (areaName !== 'local') return;
    const change = changesByKey[STORAGE_KEY];
    if (change?.newValue) callback(normalizeStoredState(change.newValue, fallbackState));
  };

  changes.addListener(listener);
  return () => changes.removeListener?.(listener);
}
function normalizeStoredState(storedState, fallbackState) {
  if (!storedState || typeof storedState !== 'object' || Array.isArray(storedState)) return fallbackState;

  const normalized = { ...fallbackState, ...storedState };
  for (const [key, fallbackValue] of Object.entries(fallbackState || {})) {
    const value = storedState[key];
    if (Array.isArray(fallbackValue) && !Array.isArray(value)) normalized[key] = fallbackValue;
    else if (isPlainObject(fallbackValue) && !isPlainObject(value)) normalized[key] = fallbackValue;
  }
  return normalized;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function getChromeStorage() {
  return globalThis.chrome?.storage?.local || null;
}
