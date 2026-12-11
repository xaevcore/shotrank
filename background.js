// Shotrank: opens the ranking page for the Dribbble profile in the active tab.
importScripts('lib/dribbble.js');

async function openResults(user, index) {
  const base = chrome.runtime.getURL('results.html');
  const url = user ? `${base}?u=${encodeURIComponent(user)}` : base;

  // Reuse a results tab that is already open for this profile.
  // (tabs.query can't match chrome-extension:// URLs, so filter by hand.)
  const tabs = await chrome.tabs.query({});
  const same = tabs.find((t) => t.url === url);
  if (same) {
    await chrome.tabs.update(same.id, { active: true });
    await chrome.windows.update(same.windowId, { focused: true });
    return same;
  }
  return chrome.tabs.create({ url, index });
}

chrome.action.onClicked.addListener((tab) => {
  openResults(DR.userFromUrl(tab && tab.url), tab ? tab.index + 1 : undefined);
});
