// sidepanel/hint-cache.js — the saved copy of each problem's hints (hints_v3_<slug>).
//
// chrome.storage.local holds 10 MB and a saved problem is ~10 KB, so a user who opens
// ~1,000 problems would fill it — and then progress, streaks and notes could no longer
// be saved. Hints can always be fetched again, so only the most recently used are kept.

export const HINT_CACHE_MAX = 300;
const ORDER = 'hintCacheOrder';   // slugs, least recently used first
export const hintKey = slug => `hints_v3_${slug}`;

// Save (or refresh) one problem's hints; drop the oldest beyond the limit. Never throws.
export async function saveHintCache(slug, hints, { max = HINT_CACHE_MAX } = {}) {
  if (!slug) return;
  try {
    try {
      await chrome.storage.local.set({ [hintKey(slug)]: hints });
    } catch (e) {
      if (!/quota/i.test(e?.message)) throw e;
      // storage full (10 MB): the older half of the saved hints goes — progress, notes and streaks need the room more
      const { [ORDER]: order } = await chrome.storage.local.get(ORDER);
      await touchHintCache(slug, { max: Math.max(1, Math.floor((Array.isArray(order) ? order.length : 0) / 2)) });
      await chrome.storage.local.set({ [hintKey(slug)]: hints });
    }
    await touchHintCache(slug, { max });
  } catch (e) {
    console.warn('LeetHint: hints not saved (they still show) →', e?.message);
  }
}

// Mark a problem's saved hints as just used (opened again); evicts beyond the limit
export async function touchHintCache(slug, { max = HINT_CACHE_MAX } = {}) {
  try {
    const saved = (await chrome.storage.local.get(ORDER))[ORDER];
    // a damaged list would stop eviction for good (and fill storage): rebuilt from the saved hints below
    const order = Array.isArray(saved) ? saved.filter(s => typeof s === 'string') : [];
    let list = order.filter(s => s !== slug).concat(slug);
    // saved before this list existed: put them in front (oldest)
    if (!order.length) {
      const all = await chrome.storage.local.get(null);
      const known = Object.keys(all).filter(k => k.startsWith('hints_v3_')).map(k => k.slice(9)).filter(s => s !== slug);
      list = [...known, slug];
    }
    const drop = list.length > max ? list.slice(0, list.length - max) : [];
    if (drop.length) await chrome.storage.local.remove(drop.map(hintKey));
    await chrome.storage.local.set({ [ORDER]: list.slice(drop.length) });
  } catch { /* storage unavailable — nothing to tidy */ }
}
