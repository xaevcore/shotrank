// Shotrank: opens the ranking page for the Dribbble profile in the active tab.
importScripts('lib/dribbble.js');

chrome.action.onClicked.addListener(async (tab) => {
  const user = DR.userFromUrl(tab && tab.url);
  const base = chrome.runtime.getURL('results.html');
  const url = user ? `${base}?u=${encodeURIComponent(user)}` : base;

  // Reuse a results tab that is already open for this profile.
  const open = await chrome.tabs.query({ url: base + '*' });
  const same = open.find((t) => t.url === url);
  if (same) {
    await chrome.tabs.update(same.id, { active: true });
    await chrome.windows.update(same.windowId, { focused: true });
    return;
  }
  chrome.tabs.create({ url, index: tab ? tab.index + 1 : undefined });
});
