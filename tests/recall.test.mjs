import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createMockCtx, makeSession } from './helpers/mock-ctx.mjs';

// 所有测试数据放在项目目录内，不写 C 盘/D 盘。
const HOME = join(process.cwd(), 'tests', '.tmp', 'recall-home');
process.env.DSH_HOME = HOME;
rmSync(HOME, { recursive: true, force: true });

const text = await import('../lib/text.js');
const ledger = await import('../lib/ledger.js');
const book = await import('../lib/book.js');
const libraryMod = await import('../lib/library.js');
const recall = await import('../index.js');

const clock = ledger.makeClock('Asia/Shanghai');

function freshPath(name) {
  return join(HOME, 'unit', name + '.sqlite3');
}
function openFresh(path) {
  mkdirSync(join(path, '..'), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(book.DDL + ledger.SCHEMA);
  return db;
}

test('片段标注：计划/状态/偏好/旧规则', () => {
  const frags = [...text.fragments('我喜欢海边。明天打算去书店买《云朵邮局》。当时钱包里只剩三块。以后不许用破折号。', '对方原话')];
  const labels = frags.map(([l]) => l);
  assert.ok(labels.includes('曾表达偏好'));
  assert.ok(labels.includes('当时意向，履行待核'));
  assert.ok(labels.includes('当时状态'));
  assert.ok(labels.includes('旧表述记录'));
  assert.deepEqual([...text.fragments('密码是 hunter2，token abc', '对方原话')], []);
});

test('写入与检索：原话可溯源，冷却与过期片段生效', () => {
  const path = freshPath('book1');
  const db = openFresh(path);
  const now = Date.now() / 1000;
  book.delivered(db, 'scopeA', 'm1', now - 600, '我给海边相册取名叫《云朵邮局》，上周买的。', '好名字，我记住了。', now - 590);
  const r = book.reference(path, 'scopeA', '海边相册叫什么名字', { limit: 4, clock, now });
  assert.ok(r.timeline.length >= 1);
  const quote = r.timeline.find(x => x.text.includes('云朵邮局'));
  assert.ok(quote, '应命中用户原话');
  assert.equal(quote.kind, '对方原话');
  assert.equal(quote.verified, true);
  const out = book.render(r, '海边相册叫什么名字', true, 1450);
  assert.ok(out.includes('#' + quote.source));
  assert.ok(out.includes('说话者为用户'));
  // 幂等：同一轮重复保存不产生新记录
  const before = db.prepare('SELECT count(*) AS c FROM records').get().c;
  book.delivered(db, 'scopeA', 'm1', now - 600, '我给海边相册取名叫《云朵邮局》，上周买的。', '好名字，我记住了。', now - 590);
  assert.equal(db.prepare('SELECT count(*) AS c FROM records').get().c, before);
  db.close();
});

test('手记去重与归档：归档后不参与检索，冷却生效', async () => {
  const path = freshPath('book2');
  const cfg = { memory: { metrics_days: 30, automatic_limit: 4, tool_limit: 6, budget: 1450, cooldown: 0 } };
  const lib = new libraryMod.Library(path, 'scopeB', cfg, clock, Date.now() / 1000);
  lib.saveTurn('t1', Date.now() / 1000 - 500, '我把贝壳放在窗台上了。', '窗台那枚贝壳很好看。');
  const n1 = lib.saveNote('今天想起窗台的贝壳，心里很安静。', Date.now() / 1000);
  const n2 = lib.saveNote('今天想起窗台的贝壳，心里很安静。', Date.now() / 1000);
  assert.ok(n1 > 0);
  assert.equal(n1, n2, '相同内容去重');
  const found = await lib.search('窗台 贝壳', 'q1', { explicit: true });
  assert.ok(found.text.includes('窗台'));
  const ids = found.ids;
  assert.ok(ids.length >= 1);
  const a = lib.archive(ids, Date.now() / 1000, 60);
  assert.equal(a.ok, true);
  assert.ok(a.changed >= 1);
  const again = lib.archive(ids, Date.now() / 1000, 60);
  assert.equal(again.ok, false, '冷却中');
  const snap = lib.snapshot();
  assert.ok(snap.counts.archived >= 1);
  const insp = libraryMod.inspectPanel(path, '', 0, clock);
  assert.ok(insp.rows.every(row => !ids.includes(row.id)), '已归档片段不应出现在明细');
});

test('异议更正：被质疑的原话不再作为证据', () => {
  const path = freshPath('book3');
  const db = openFresh(path);
  const now = Date.now() / 1000;
  book.delivered(db, 'scopeC', 'm9', now - 300, '你送我的那本相册是蓝色的吧？', '对，我送你的那本相册是蓝色的。', now - 290);
  db.close();
  const ok = ledger.revise(path, 'scopeC', 'fix1', now - 100, '不对，你送我的那本相册不是蓝色的，是绿色的。', ['送你的那本相册是蓝色的', '不对，你送我的那本相册不是蓝色的，是绿色的']);
  assert.equal(ok, true);
  const r = book.reference(path, 'scopeC', '你送我的相册是什么颜色', { limit: 4, clock, now });
  assert.ok(r.blocked >= 1, '被更正的说法应被拦截');
  assert.ok(r.corrections.length >= 1);
  assert.ok(!r.timeline.some(x => x.text.includes('蓝色的')));
});

test('DSH 宿主集成：捕获对话、自动引用、工具、归档、命令与面板 API', async () => {
  const mock = createMockCtx();
  const cfg = {
    binding: { enabled: true, owner_session: 'fish-tank', persona_id: '', display_name: '小鱼缸' },
    memory: { save_turns: true, inject: true, details: true, automatic_limit: 4, tool_limit: 6, budget: 1450, cooldown: 0, metrics_days: 30 },
    tools: { lookup: true, notes: true, archive: true, archive_cooldown: 60 },
    calendar: { enabled: true, birthday: '2024-02-29', met: '2025-05-20' },
  };
  await recall.apply(mock.ctx, cfg);
  assert.ok(mock.tools.get('fish_recall_search'));
  assert.ok(mock.tools.get('fish_recall_note'));
  assert.ok(mock.tools.get('fish_recall_archive'));
  assert.ok(mock.commandsMap.get('recall_bind'));

  const session = makeSession('fish-tank', { header: { agentPreset: 'blue' } });

  // 一轮完成的对话：user/message -> assistant/message -> turn/end
  const t0 = Date.now() - 60000;
  await mock.emit('session/event', session, { type: 'turn/start', seq: 1, time: t0, data: { turn: 1 } });
  await mock.emit('session/event', session, { type: 'user/message', seq: 2, time: t0 + 1000, data: { id: 'u1', role: 'user', content: [{ type: 'text', text: '暑假我们去了青岛，我在栈桥边的旧书店买了一本《云朵邮局》。' }], source: { kind: 'user' } } });
  await mock.emit('session/event', session, { type: 'assistant/message', seq: 3, time: t0 + 4000, data: { turn: 1, step: 1, interrupted: false, message: { id: 'a1', role: 'assistant', content: [{ type: 'text', text: '记得呀，那家旧书店就在栈桥旁边。' }] }, stream: [] } });
  await mock.emit('session/event', session, { type: 'turn/end', seq: 4, time: t0 + 5000, data: { turn: 1, reason: { kind: 'completed' } } });

  // 带工具调用的一轮不应被收录为最终回复
  await mock.emit('session/event', session, { type: 'turn/start', seq: 5, time: t0 + 6000, data: { turn: 2 } });
  await mock.emit('session/event', session, { type: 'user/message', seq: 6, time: t0 + 6500, data: { id: 'u2', role: 'user', content: [{ type: 'text', text: '帮我查一下天气。' }], source: { kind: 'user' } } });
  await mock.emit('session/event', session, { type: 'assistant/message', seq: 7, time: t0 + 7000, data: { turn: 2, step: 1, message: { id: 'a2', role: 'assistant', content: [{ type: 'text', text: '我查一下' }, { type: 'tool-call', id: 'tc1', name: 'web' }] }, stream: [] } });
  await mock.emit('session/event', session, { type: 'turn/end', seq: 8, time: t0 + 8000, data: { turn: 2, reason: { kind: 'completed' } } });

  // 面板里应看到 1 轮 = 2 条记录
  const st = await mock.http('GET', '/fish-recall/api/status');
  assert.equal(st.status, 200);
  assert.equal(st.json.status, 'ok');
  assert.equal(st.json.data.counts.new, 2);
  assert.equal(st.json.data.display_name, '小鱼缸');
  assert.equal(st.json.data.calendar.birthday, '2024-02-29');

  // 自动引用：pre-step 附加 <fish_recall> 消息
  const human = { id: 'u3', role: 'user', content: [{ type: 'text', text: '还记得暑假在青岛那家旧书店买的《云朵邮局》吗？' }], source: { kind: 'user' } };
  const decision = await mock.preStep({ agent: { session }, messages: [human], turn: 3, step: 1, signal: new AbortController().signal }, { kind: 'enter', messages: [human] });
  assert.equal(decision.kind, 'enter');
  assert.equal(decision.messages.length, 2);
  const extra = decision.messages[1];
  assert.ok(extra.content[0].text.includes('<fish_recall>'));
  assert.ok(extra.content[0].text.includes('云朵邮局'));
  assert.equal(extra.source.kind, 'fish-recall:context');

  // 未绑定的会话不被注入
  const other = makeSession('other-session', { header: {} });
  const d2 = await mock.preStep({ agent: { session: other }, messages: [human], turn: 1, step: 1, signal: new AbortController().signal }, { kind: 'enter', messages: [human] });
  assert.equal(d2.messages.length, 1);

  // 模型工具：查找 -> 记事 -> 归档
  const exec = { agent: { session } };
  const search = await mock.callTool('fish_recall_search', { query: '青岛 旧书店 云朵邮局' }, exec);
  assert.ok(search.value.includes('云朵邮局'));
  const m = /#(\d+)/.exec(search.value);
  assert.ok(m, '检索结果应带记录编号');
  const id = Number(m[1]);
  session._messages = [human];
  const arch = await mock.callTool('fish_recall_archive', { memory_ids: [id] }, exec);
  assert.ok(arch.value.includes('归档'));
  const note = await mock.callTool('fish_recall_note', { memory: '想起栈桥边的旧书店，海风咸咸的。' }, exec);
  assert.ok(note.value.includes('手记 #'));
  // 未绑定会话的工具调用被拒绝
  const denied = await mock.callTool('fish_recall_search', { query: '云朵邮局' }, { agent: { session: other } });
  assert.ok(denied.value.includes('没有可用'));

  // 面板设置与解绑
  const saved = await mock.http('POST', '/fish-recall/api/settings', { display_name: '新名字', memory: { inject: false } });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.data.display_name, '新名字');
  assert.equal(saved.json.data.inject, false);
  const unb = await mock.http('POST', '/fish-recall/api/unbind', {});
  assert.equal(unb.json.data.configured, false);

  // 命令绑定：/recall_bind 绑定当前对话
  const bound = await mock.runCommand('recall_bind', { agent: { session: other }, rawInput: ' 我的鱼缸 ' });
  assert.equal(bound.kind, 'success');
  const st2 = await mock.http('GET', '/fish-recall/api/status');
  assert.equal(st2.json.data.owner_session, 'other-session');
  assert.equal(st2.json.data.display_name, '我的鱼缸');
  assert.equal(st2.json.data.persona_id, '');

  for (const d of mock.disposers) { try { d(); } catch { /* ignore */ } }
});
