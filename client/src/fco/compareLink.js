export const MAX_COMPARE = 4;
export const COMPARE_PATH = '/compare';

export function compareSearch(ids) {
  return ids.length ? `?ids=${ids.join(',')}` : '';
}

// The cards named by a shared link, or null when the address names none.
export function idsFromCompareUrl({ pathname, search } = window.location) {
  if (pathname !== COMPARE_PATH) return null;
  const ids = (new URLSearchParams(search).get('ids') || '').split(',').filter((id) => /^[0-9a-f]{24}$/i.test(id));
  return ids.length ? [...new Set(ids)].slice(0, MAX_COMPARE) : null;
}
