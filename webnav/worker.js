// Couch OS TV navigation - injection fallback (2026-11-16).
// The launcher starts Edge with Seanime as the app page. Edge loads that first page before it has registered this
// command-line extension, and declared content scripts are never added to a page that is already loaded - so the
// D-pad did nothing in the window opened at startup (windows opened later worked). This worker injects nav.js/nav.css
// into every open Seanime page when it starts, and again whenever a Seanime page finishes loading.
// nav.js guards itself (window.__couchNav), so a page that already has it is left alone.
const MATCH = ['http://127.0.0.1:43211/*', 'http://localhost:43211/*'];
const isSeanime = (url) => /^http:\/\/(127\.0\.0\.1|localhost):43211\//.test(url || '');

async function inject(tabId) {
  try {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['nav.css'] });
    await chrome.scripting.executeScript({ target: { tabId }, files: ['nav.js'] });
  } catch (e) { /* tab closed or not ready yet - the next "complete" event tries again */ }
}
async function injectAll() {
  const tabs = await chrome.tabs.query({ url: MATCH });
  for (const t of tabs) inject(t.id);
}

chrome.runtime.onStartup.addListener(injectAll);
chrome.runtime.onInstalled.addListener(injectAll);
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === 'complete' && isSeanime(tab.url)) inject(tabId);
});
injectAll();
