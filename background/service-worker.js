// service-worker.js
// Ephemeral background script — NO global state variables!
// All state lives in chrome.storage

// AI generation happens in sidepanel.js (has window access)
// Service worker only handles storage + tab management

import { planQueue, migrateQueue, localDate, DEFAULT_DAILY_LIMIT } from '../shared/revision.js';

// ─────────────────────────────────────────────
// SIDE PANEL — per tab, on leetcode.com (problem pages show hints; the home page,
// problem list etc. show "open a problem" plus Revision, Companies and Stats)
// The panel is DISABLED globally and enabled per tab. A tab-specific panel
// is hidden automatically when you switch to another tab (e.g. a new tab)
// and comes back when you return. Opening it with { windowId } instead would
// make it window-wide — it would then follow you into every tab.
// ─────────────────────────────────────────────
const PANEL_PATH = 'sidepanel/sidepanel.html';
const isProblemUrl = url => /^https:\/\/leetcode\.com\/problems\/[^/?#]+/.test(url || '');
const isLeetCodeUrl = url => /^https:\/\/leetcode\.com(\/|$)/.test(url || '');

function syncPanelForTab(tabId, url) {
  return chrome.sidePanel.setOptions(
    isLeetCodeUrl(url) ? { tabId, path: PANEL_PATH, enabled: true } : { tabId, enabled: false }
  ).catch(() => {});   // tab may have closed meanwhile
}

// Global default off, then enable it for LeetCode tabs that are already open
async function initPanels() {
  await chrome.sidePanel.setOptions({ enabled: false });
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map(t => syncPanelForTab(t.id, t.url)));
}
chrome.runtime.onInstalled.addListener(initPanels);
chrome.runtime.onStartup.addListener(initPanels);

// Anonymous install ID — one random UUID per install, sent as
// X-LeetHint-Install so the server's limits and free trials are per install,
// not per Wi-Fi. Not linked to any account. (api/ai.js creates it too if the
// side panel runs first.)
chrome.runtime.onInstalled.addListener(async () => {
  try {
    const { installId } = await chrome.storage.local.get('installId');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(installId)) await chrome.storage.local.set({ installId: crypto.randomUUID() });
  } catch (e) {
    console.warn('LeetHint SW: could not create the install ID', e.message);
  }
});

// Open the panel for THIS tab when the icon is clicked on any LeetCode page.
// Not awaited before open(): sidePanel.open() must run while the click still
// counts as a user gesture. Both calls are queued in order.
chrome.action.onClicked.addListener((tab) => {
  if (!isLeetCodeUrl(tab.url)) return;
  chrome.sidePanel.setOptions({ tabId: tab.id, path: PANEL_PATH, enabled: true });
  chrome.sidePanel.open({ tabId: tab.id }).catch(e => console.warn('LeetHint SW: could not open panel', e.message));
});

// Slug of the last problem the history listener loaded (reset when the tab leaves problems)
let lastDetectedSlug = '';

// Keep each tab's panel in step with its URL — including in-page (SPA)
// navigation, which changes the URL without a 'complete' load
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!changeInfo.url && changeInfo.status !== 'complete') return;
  // Without the "tabs" permission Chrome shows a tab's URL only on leetcode.com (the one
  // host LeetHint may access): an empty URL here means the tab is on some other site
  const url = changeInfo.url || tab.url || '';

  await syncPanelForTab(tabId, url);

  // A problem URL: in-page navigation (LeetCode's router calls history.pushState) or a
  // full load. Chrome reports both here as status 'loading' + url (checked in Chrome), so
  // no webNavigation permission is needed; onProblemUrl copes with either.
  if (changeInfo.url && isProblemUrl(changeInfo.url)) {
    onProblemUrl(tabId, changeInfo.url);
    return;
  }

  // Only send NO_PROBLEM if this tab explicitly navigated away from a problem
  // (Don't fire on tab switches — only on actual page navigations)
  if (!isProblemUrl(url) && !url.startsWith('chrome://') && !url.startsWith('chrome-extension://') && (url || changeInfo.status)) {
    // The history listener below only sees /problems/ URLs, so reset here: going
    // problem A → home → problem A in-page must load A again, not skip it as "same"
    lastDetectedSlug = '';
    await chrome.storage.local.remove('currentProblem');
    chrome.runtime.sendMessage({ type: 'NO_PROBLEM', tabId }).catch(() => {});
  }
});


// ─────────────────────────────────────────────
// SPA NAVIGATION DETECTION
// When LeetCode's React router calls history.pushState() (Next problem, links,
// back/forward), Chrome reports the new URL through tabs.onUpdated (changeInfo.url),
// which needs only the leetcode.com host permission, not "tabs" or "webNavigation".
// ─────────────────────────────────────────────


// Get problem data from the tab's content script, injecting it first if it
// isn't there (e.g. tab opened before the extension was installed/reloaded).
// Polls briefly instead of sleeping a fixed second after injecting.
// waitForPage: on a fresh page load the manifest's content script arrives by itself
// (document_idle), so give it up to ~2.5 s before injecting a second copy.
async function askContentScript(tabId, { waitForPage = false } = {}) {
  try {
    const res = await chrome.tabs.sendMessage(tabId, { type: 'GET_PROBLEM_DATA' });
    if (res?.data?.title || res?.data?.notFound) return res.data;
  } catch (e) {
    let pageCopyAnswered = false;
    for (let waited = 0; waitForPage && waited < 2500 && !pageCopyAnswered; waited += 250) {
      await new Promise(r => setTimeout(r, 250));
      const res = await chrome.tabs.sendMessage(tabId, { type: 'GET_PROBLEM_DATA' }).catch(() => null);
      if (res?.data?.title || res?.data?.notFound) return res.data;
      pageCopyAnswered = !!res;   // the page's own copy is there, still loading: no second copy
    }
    if (!pageCopyAnswered) {
      console.log('LeetHint SW: content script not ready, injecting...');
      await chrome.scripting.executeScript({ target: { tabId }, files: ['shared/problem-data.js', 'content/content.js'] }).catch(() => {});
    }
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await chrome.tabs.sendMessage(tabId, { type: 'GET_PROBLEM_DATA' }).catch(() => null);
    if (res?.data?.title || res?.data?.notFound) return res.data;
    await new Promise(r => setTimeout(r, 150));
  }
  return null;
}

// Called by tabs.onUpdated (above) when a tab's URL changes in-page to a problem.
// (Leaving the problems in-page is handled there too: it resets lastDetectedSlug.)
async function onProblemUrl(tabId, url) {
  const match = (url || '').match(/leetcode\.com\/problems\/([^/?#]+)/);
  if (!match) return;

  const newSlug = match[1].toLowerCase();
  if (newSlug === lastDetectedSlug) return;   // Same problem — ignore
  lastDetectedSlug = newSlug;

  console.log('LeetHint SW: SPA nav detected → slug:', newSlug);

  // Clear stale cached problem immediately
  await chrome.storage.local.remove('currentProblem');

  // Brief pause so a rapid second navigation can cancel this one. The content
  // script fetches by slug from the API, so it doesn't need React to re-render.
  await new Promise(r => setTimeout(r, 150));

  // Verify tab still has the same slug (user didn't navigate again)
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.url || !tab.url.includes(newSlug)) {
      console.log('LeetHint SW: slug changed again, aborting');
      return;
    }

    // Ask content script for fresh problem data
    const data = await askContentScript(tabId, { waitForPage: true });

    if (data?.title) {
      console.log('LeetHint SW: New problem →', data.title);
      await chrome.storage.local.set({ currentProblem: data });
      // Broadcast to sidepanel
      chrome.runtime.sendMessage({ type: 'PROBLEM_DETECTED', payload: data }).catch(() => {});
    } else {
      console.warn('LeetHint SW: Could not extract problem data for slug:', newSlug);
    }
  } catch (e) {
    console.warn('LeetHint SW: in-page navigation handler error:', e.message);
  }
}




// Handle messages from content script and side panel
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {

    // Content script detected a problem — store it
    if (message.type === 'PROBLEM_DETECTED') {
      await chrome.storage.local.set({
        currentProblem: message.payload
      });
      sendResponse({ success: true });
    }

    // Side panel is asking for the current problem
    if (message.type === 'GET_CURRENT_PROBLEM') {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

        if (!tab?.url?.includes('leetcode.com/problems/')) {
          // Not on a LeetCode problem page — clear stale data
          await chrome.storage.local.remove('currentProblem');
          sendResponse({ success: true, data: null });
          return;
        }

        // ── FAST PATH: return cached data — only if it's for THIS tab's problem ──
        const tabSlug = (tab.url.match(/leetcode\.com\/problems\/([^/?#]+)/)?.[1] || '').toLowerCase();
        const stored = await chrome.storage.local.get('currentProblem');
        if (stored.currentProblem?.title && stored.currentProblem.slug?.toLowerCase() === tabSlug) {
          sendResponse({ success: true, data: stored.currentProblem });
          return;
        }

        // ── SLOW PATH: storage empty — ask content script directly ──
        const data = await askContentScript(tab.id);
        if (data?.notFound) {   // LeetCode says there's no such problem
          await chrome.storage.local.remove('currentProblem');
          sendResponse({ success: true, data: null, notFound: true });
          return;
        }
        if (data?.title) {
          await chrome.storage.local.set({ currentProblem: data });
          sendResponse({ success: true, data });
          return;
        }

      } catch (e) {
        console.log('LeetHint SW: tab query failed', e.message);
      }

      // Final fallback
      sendResponse({ success: true, data: null });
    }

  })();
  return true; // Keep channel open for async response
});


// ─────────────────────────────────────────────
// REVISION BADGE — number of problems due today on the extension icon
// Recounted whenever the queue or the daily limit changes, and just after
// local midnight (when new reviews fall due). The hourly alarm is a safety
// net for sleep / time-zone changes.
// ─────────────────────────────────────────────
async function updateRevisionBadge() {
  const { revisionQueue = {}, revisionDailyLimit = DEFAULT_DAILY_LIMIT } =
    await chrome.storage.local.get(['revisionQueue', 'revisionDailyLimit']);
  // Old-format items: migrate in place (same result the panel would write)
  const { queue, changed } = migrateQueue(revisionQueue, revisionDailyLimit);
  if (changed) await chrome.storage.local.set({ revisionQueue: queue });   // re-runs this via onChanged

  const due = planQueue(queue, { limit: revisionDailyLimit, today: localDate() }).dueToday.length;
  await chrome.action.setBadgeBackgroundColor({ color: '#00c46a' });
  await chrome.action.setBadgeText({ text: due ? String(due) : '' });
  await chrome.action.setTitle({ title: due ? `LeetHint — ${due} problem${due === 1 ? '' : 's'} to revise today` : 'LeetHint' });
}

function scheduleMidnightAlarm() {
  const next = new Date();
  next.setHours(24, 0, 5, 0);   // a few seconds past the coming local midnight
  chrome.alarms.create('revision-midnight', { when: next.getTime() });
  chrome.alarms.create('revision-hourly', { periodInMinutes: 60 });
}

chrome.alarms.onAlarm.addListener(alarm => {
  if (!alarm.name.startsWith('revision-')) return;
  if (alarm.name === 'revision-midnight') scheduleMidnightAlarm();
  updateRevisionBadge().catch(() => {});
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.revisionQueue || changes.revisionDailyLimit)) {
    updateRevisionBadge().catch(() => {});
  }
});

chrome.runtime.onInstalled.addListener(() => { scheduleMidnightAlarm(); updateRevisionBadge().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { scheduleMidnightAlarm(); updateRevisionBadge().catch(() => {}); });
