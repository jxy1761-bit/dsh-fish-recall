// DSH bridge shim for the original AstrBot recall panel.
// It provides window.AstrBotPluginView and maps the panel's apiGet calls onto /fish-recall/api.
(function () {
  const API = '/fish-recall/api';
  async function request(method, path, params, body) {
    const url = new URL(API + path, window.location.origin);
    if (params) for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    const init = { method, headers: { 'content-type': 'application/json' }, cache: 'no-store' };
    if (body !== undefined) init.body = JSON.stringify(body);
    const res = await fetch(url.toString(), init);
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { throw new Error('后端返回的不是 JSON'); }
    if (!res.ok || !data || data.status !== 'ok') throw new Error((data && data.error) || ('请求失败 ' + res.status));
    return data;
  }
  window.AstrBotPluginView = {
    ready: async () => {},
    onContext: () => {},
    apiGet: async (endpoint, params = {}) => {
      if (endpoint === 'recall/status') {
        if (params.target === 'peer') return request('GET', '/status', { target: 'peer' });
        if (params.detail === '1') return request('GET', '/status', { detail: '1', q: params.q || '', offset: params.offset || '0' });
        return request('GET', '/status', {});
      }
      throw new Error('未知接口：' + endpoint);
    },
    apiPost: async (endpoint, body = {}) => {
      if (endpoint === 'recall/manage') return request('POST', '/settings', body);
      throw new Error('未知接口：' + endpoint);
    },
  };
})();
