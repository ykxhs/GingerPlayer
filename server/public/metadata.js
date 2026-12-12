const id = location.hash.slice(1);
if (window.parent !== window && /^(BV[0-9A-Za-z]+|av\d+)$/.test(id)) {
  const url = new URL('https://api.bilibili.com/x/web-interface/view');
  if (id.startsWith('av')) url.searchParams.set('aid', id.slice(2));
  else url.searchParams.set('bvid', id);
  url.searchParams.set('jsonp', 'jsonp');
  url.searchParams.set('callback', 'onVideo');
  let sent = false;
  const finish = (payload) => {
    if (sent) return;
    sent = true;
    const video = payload?.code === 0 ? payload.data : null;
    window.parent.postMessage({ video }, location.origin);
  };
  window.onVideo = finish;
  const script = document.createElement('script');
  script.src = url;
  // A challenge or plain JSON response can finish loading without invoking the callback.
  script.onload = script.onerror = () => finish(null);
  document.head.append(script);
}
