// Timers in a dedicated worker aren't throttled when the tab is in the background,
// so the scan keeps its pace while you use other tabs.
self.onmessage = (e) => {
  const { id, ms } = e.data;
  setTimeout(() => self.postMessage(id), ms);
};
