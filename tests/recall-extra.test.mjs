import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createMockCtx, makeSession } from './helpers/mock-ctx.mjs';

const HOME = join(process.cwd(), 'tests', '.tmp', 'recall-extra');
process.env.DSH_HOME = HOME;
rmSync(HOME, { recursive: true, force: true });
mkdirSync(HOME, { recursive: true });

const ledger = await import('../lib/ledger.js');
const { Library } = await import('../lib/library.js');
const { createEmbedder } = await import('../lib/embedding.js');
const recall = await import('../index.js');
const clock = ledger.makeClock('Asia/Shanghai');

function startEmbedServer() {
  const calls = [];
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || !req.url.endsWith('/embeddings')) { res.statusCode = 404; res.end('{}'); return; }
    if (req.headers.authorization !== 'Bearer test-embed-key') { res.statusCode = 401; res.end('{}'); return; }
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      calls.push(body);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: body.input.map(() => ({ embedding: [1, 0, 0, 0] })) }));
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, calls })));
}

test('向量检索：后台编码队列 + 混合召回（无词面重叠也能找回原话）', async () => {
  const { server, port, calls } = await startEmbedServer();
  process.env.TEST_EMBED_KEY = 'test-embed-key';
  try {
    const embedder = createEmbedder({ enabled: true, base_url: 'http://127.0.0.1:' + port + '/v1', api_key_env: 'TEST_EMBED_KEY', model: 'embed-test', timeout: 5, batch_size: 4, interval: 1, threshold: 0.64 });
    assert.ok(embedder);
    const cfg = { memory: { metrics_days: 30, automatic_limit: 4, tool_limit: 6, budget: 1450, cooldown: 0 }, embedding: { threshold: 0.64, batch_size: 4, interval: 1 } };
    const path = join(HOME, 'vec', 'book.sqlite3');
    const lib = new Library(path, 'scopeV', cfg, clock, Date.now() / 1000, embedder);
    lib.start();
    const now = Date.now() / 1000;
    lib.saveTurn('m1', now - 60, '暑假我去青岛的旧书店买了云朵邮局那本书', '听起来很不错。');
    // 等后台队列编码完成（初始 300ms + 一次请求）
    let snap = null;
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 200));
      snap = lib.snapshot();
      if (snap.counts.pending === 0 && calls.length > 0) break;
    }
    assert.ok(calls.length > 0, '应调用嵌入接口');
    assert.equal(calls[0].model, 'embed-test');
    assert.equal(snap.embedding_enabled, true);
    assert.equal(snap.counts.pending, 0, '待编码记录应清零');
    // 查询词与原文没有任何词面重叠：只能靠向量召回
    const found = await lib.search('苹果香蕉橘子', 'q-vec', { explicit: true });
    assert.ok(found.text.includes('云朵邮局'), '向量召回应找回原话: ' + found.text.slice(0, 200));
    assert.ok(found.ids.length >= 1);
    const after = lib.snapshot();
    assert.ok(after.metrics.hybrid >= 1, '混合检索次数应计入统计');
    lib.stop();
  } finally { server.close(); }
});

test('行动回执：外部世界的购入/工资/车费回执可附到检索结果', async () => {
  const cfg = { memory: { metrics_days: 30, automatic_limit: 4, tool_limit: 6, budget: 1450, cooldown: 0 } };
  const path = join(HOME, 'rcpt', 'book.sqlite3');
  const lib = new Library(path, 'scopeR', cfg, clock);
  const now = Date.now() / 1000;
  lib.saveTurn('m1', now - 300, '今天去便利店买点吃的。', '好呀，路上小心。');
  const found = await lib.search('我买了什么，工资呢', 'q-r', { explicit: true, receipts: [
    { id: 'abc123', stamp: now - 100, kind: '购入', item: '面包', qty: 2, amount: 12, remaining: 224, text: '买了2份面包，花了12贝。' },
    { id: 'def456', stamp: now - 50, kind: '工资', item: '街角咖啡', amount: 36, tip: 4, start: '09:00', end: '12:00', text: '工钱' },
  ], days: 7 });
  assert.ok(found.text.includes('本人行动回执'));
  assert.ok(found.text.includes('购入 · 面包 ×2 · 12贝'));
  assert.ok(found.text.includes('工资 · 街角咖啡'));
  // 伪造/过期的回执不会出现
  const none = await lib.search('我买了什么', 'q-r2', { explicit: true, receipts: [{ id: 'x', stamp: now - 30 * 86400, kind: '购入', item: '面包', amount: 1 }], days: 7 });
  assert.ok(!none.text.includes('本人行动回执'));
});

test('配对共享与匿名统计、原版潮笺面板托管', async () => {
  process.env.DSH_HOME = join(HOME, 'case-panel');
  const mock = createMockCtx();
  const cfg = {
    binding: { enabled: true, owner_session: 'tank', persona_id: '', display_name: '小鱼缸' },
    memory: { save_turns: true, inject: false, details: true, cooldown: 0 },
    peer: { enabled: true, url: 'http://127.0.0.1:9', token: '', share: true, timeout: 1 },
  };
  await recall.apply(mock.ctx, cfg);
  const session = makeSession('tank', { header: { agentPreset: 'blue' } });
  await mock.emit('session/event', session, { type: 'turn/start', seq: 1, time: Date.now(), data: { turn: 1 } });
  await mock.emit('session/event', session, { type: 'user/message', seq: 2, time: Date.now(), data: { id: 'u1', role: 'user', content: [{ type: 'text', text: '我给海边相册取名叫云朵邮局。' }], source: { kind: 'user' } } });
  await mock.emit('session/event', session, { type: 'assistant/message', seq: 3, time: Date.now(), data: { turn: 1, step: 1, message: { id: 'a1', role: 'assistant', content: [{ type: 'text', text: '好名字，我记住了。' }] }, stream: [] } });
  await mock.emit('session/event', session, { type: 'turn/end', seq: 4, time: Date.now(), data: { turn: 1, reason: { kind: 'completed' } } });

  // 匿名统计：只给数字
  const anon = await mock.http('GET', '/fish-recall/api/peer-stats');
  assert.equal(anon.status, 200);
  assert.equal(anon.json.data.online, true);
  assert.equal(anon.json.data.counts.new, 2);
  assert.equal(JSON.stringify(anon.json.data).includes('云朵邮局'), false, '不应泄露原文');
  assert.deepEqual(anon.json.data.recent, []);

  // 本地状态包含原版面板需要的字段
  const st = (await mock.http('GET', '/fish-recall/api/status')).json.data;
  assert.equal(st.state, 'ready');
  assert.equal(st.allow_peer, true);
  assert.equal(typeof st.utc_offset_minutes, 'number');
  assert.equal(st.counts.fragments >= 1, true);
  // 配对端不可达时返回 online:false
  const peer = await mock.http('GET', '/fish-recall/api/status?target=peer');
  assert.equal(peer.status, 200);
  assert.equal(peer.json.data.online, false);

  // 原版面板静态托管（iframe）：index.html 注入 dsh-bridge.js，桥接脚本可用
  const html = await mock.http('GET', '/fish-recall/panel/');
  assert.equal(html.status, 200);
  assert.ok(html.text.includes('dsh-bridge.js'));
  assert.ok(html.text.includes('recall.js'));
  const bridge = await mock.http('GET', '/fish-recall/panel/dsh-bridge.js');
  assert.equal(bridge.status, 200);
  assert.ok(bridge.text.includes('AstrBotPluginView'));
  const js = await mock.http('GET', '/fish-recall/panel/recall.js');
  assert.equal(js.status, 200);
  assert.ok(js.text.includes('apiGet'));

  // 关闭分享后匿名统计被拒绝
  await mock.http('POST', '/fish-recall/api/settings', { peer: { share: false } });
  const denied = await mock.http('GET', '/fish-recall/api/peer-stats');
  assert.equal(denied.status, 403);

  for (const d of mock.disposers) { try { d(); } catch { /* ignore */ } }
});
