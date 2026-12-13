const STORAGE_KEY = 'gingerPlayerState';
let memoryState = null;

export async function loadState(fallbackState, { strict = false } = {}) {
  const storage = getChromeStorage();
  if (!storage) return normalizeStoredState(memoryState, fallbackState);

  try {
    const result = await storage.get(STORAGE_KEY);
    return normalizeStoredState(result[STORAGE_KEY], fallbackState);
  } catch {
    if (strict) throw new Error('无法读取本地音乐库，已停止操作以保护歌单，请重试');
    return normalizeStoredState(memoryState, fallbackState);
  }
}

export async function saveState(state) {
  memoryState = state;
  const storage = getChromeStorage();
  if (!storage) return true;

  try {
    await storage.set({ [STORAGE_KEY]: state });
    return true;
  } catch {
    return false;
  }
}

export function subscribeState(callback, fallbackState = null) {
  const changes = globalThis.chrome?.storage?.onChanged;
  if (!changes?.addListener) return () => {};

  const listener = (changesByKey, areaName) => {
    if (areaName !== 'local') return;
    const change = changesByKey[STORAGE_KEY];
    if (!change?.newValue) return;
    const { oldValue, newValue } = change;
    const positionOnly = Boolean(oldValue && oldValue.playbackPosition !== newValue.playbackPosition &&
      JSON.stringify({ ...oldValue, playbackPosition: newValue.playbackPosition }) === JSON.stringify(newValue));
    callback(normalizeStoredState(newValue, fallbackState), positionOnly);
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
