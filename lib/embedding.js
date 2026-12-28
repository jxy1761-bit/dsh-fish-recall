/**
 * 潮笺 · 可选向量检索（对应 AstrBot 潮笺 embedding 分组）。
 * DSH 没有 AstrBot 的嵌入提供方注册表，改为直接调用 OpenAI 兼容的 /embeddings 接口。
 * 服务不可用或未配置时，关键词检索照常可用。
 */
export function createEmbedder(cfg = {}, log = () => {}) {
  if (cfg.enabled !== true) return null;
  const base = String(cfg.base_url || '').trim().replace(/\/+$/, '');
  const model = String(cfg.model || '').trim();
  if (!base || !model) return null;
  let key = '';
  const envName = String(cfg.api_key_env || '').trim();
  if (envName) key = String(process.env[envName] || '').trim();
  if (!key && typeof cfg.api_key === 'string') key = cfg.api_key.trim();
  const dims = Number.isFinite(Number(cfg.dimensions)) && Number(cfg.dimensions) > 0 ? Number(cfg.dimensions) : 0;
  const timeoutMs = Math.max(1, Math.min(60, Number(cfg.timeout) || 5)) * 1000;
  let lastWarn = 0;

  async function encode(texts, signal) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const res = await fetch(base + '/embeddings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify({ model, input: texts, ...(dims ? { dimensions: dims } : {}) }),
      redirect: 'error', signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
    if (!res.ok) {
      if (Date.now() - lastWarn > 60000) { lastWarn = Date.now(); log('[fish-recall] 嵌入接口返回 ' + res.status); }
      throw new Error('embedding http ' + res.status);
    }
    const json = await res.json();
    const data=Array.isArray(json?.data)?json.data.slice():[];
    if(data.some(x=>x?.index!==undefined)){
      data.sort((a,b)=>a.index-b.index);
      if(data.some((x,i)=>x.index!==i))throw Error('Invalid embedding index');
    }
    const rows=data.map(x=>x.embedding);
    if (!rows || rows.length !== texts.length) throw new Error('unexpected vector count');
    return rows.map((row) => {
      if (!Array.isArray(row) || row.length < 1 || row.length > 32768 || row.length!==(dims||rows[0].length)) throw new Error('unexpected vector dimension');
      let norm = 0;
      for (const v of row) { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('invalid embedding'); norm += v * v; }
      norm = Math.sqrt(norm);
      if (!Number.isFinite(norm) || norm < 1e-8) throw new Error('invalid embedding');
      const out = new Float32Array(row.length);
      for (let i = 0; i < row.length; i++) out[i] = row[i] / norm;
      return out;
    });
  }
  return { encode, identity: `${base}\u0000${model}\u0000${dims}` };
}
