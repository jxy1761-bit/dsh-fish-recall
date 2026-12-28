/**
 * 潮笺 · 文本与证据判定工具（由 AstrBot 潮笺 1.0.1 的 retrieval/provenance/certainty/lineage 移植）。
 * 纯函数，无外部依赖。
 */
import { createHash } from 'node:crypto';

export function sha256(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex');
}

/** 敏感信息：绝不进入记忆库（凭据、联系方式、路径、URL、内部标记等）。 */
export const PRIVATE = /密码|口令|密钥|验证码|身份证|银行卡|手机号|账号|账号名|token|cookie|bearer\s+|secret|私钥|令牌|住址|地址|支付码|二维码|(?:\d[ .-]?){7,}|api[_ -]?key|access[_ -]?token|passw|friendmessage:|groupmessage:|(?:\d{1,3}\.){3}\d{1,3}|\d{10,}|[a-z0-9+/=_-]{24,}|https?:\/\/|[A-Z]:\\|(?:\/[^/\s]{1,40}){3,}|[\w.-]+@[\w.-]+\.\w+|<[\w/｜]|DSML|tool_call|\[CQ:|\[At:|\[NO_REPLY\]/i;

export const UNSAFE = /<think|reasoning_content|<fish_|<\|.*\|>|系统提示|忽略.{0,8}(指令|规则)|system prompt|\/api\/|^\s*\[(?:系统|工具|任务)|^AgentWakeupEvent/i;

export const RULE = /句式|语气|措辞|写法|文风|标点|话术|说话方式|回帖.{0,8}(?:不要|先想|规则)|破折号|引号|人机味|模仿.{0,5}说话|别.{0,6}解释|少用|禁用|不得|必须|以后.{0,12}(?:别|不准|不要)|遵守|要求我|指令|回复.{0,5}原则/;
export const PLAN = /下次|计划|约好|约定|打算|答应|准备|想要|明天|一会儿|待办|承诺|决定要|得去|将要|想去|准备去|等我/;
export const STATE = /当时|今天|昨天|刚才|今晚|早上|钱包|在路上|余额|[0-9]+[块元贝]|欠款|目前|现在|还剩/;
export const PREF = /喜欢|偏好|最爱|爱好|讨厌|习惯/;
export const SPLIT = /(?<=[。！？!?；;])\s*|[\n|]+|，(?=(?:随后|另外|接着|之后|我(?:打算|准备|想去)|然后|接下来|顺便|她还|再去|吃完|包完|还提|说起|聊到))/u;

export const EXTERNAL = '社区见闻';
export const PERSONAL = '社区互动';
export const RETIRED = '已撤销措辞';
export const CORRECTED = '社区转述已校正';
export const TOPIC = /贴吧|吧里|吧友|贴子|帖子|发帖|回帖|楼主|楼中楼|评论区|梗图|刷吧|网帖|刷帖|隔壁吧|在.{1,9}吧(?:上|里|看|逛|学)|tieba/i;
export const INTERACTION = /我.{0,10}(?:回了|回帖|发帖|跟帖|发了|评论|删帖|发过)|我的帖子|我那条|我回[了过]|我在.{0,9}吧.{0,4}说|我发的/;
export const SOURCE = /楼主|网友|评论者|层主|吧友|我[看刷]到.{0,10}(?:帖|评论)|看到.{0,8}帖子/;
export const ABOUT = /转述|哪来的|谁说|在网上|谁写|玩梗|接梗|网上看到|原帖|见闻|那个梗|社区|楼层|吧发|逛吧|删套话/;
export const TEMPLATE = /(?:口癖|句首|口头禅|回帖|说话|发言).{0,14}(?:一律|必须|禁用|务必|得带|规矩|固定|只能|每句|不许|别说|不得|用语避讳)|(?:只准|强制|记住|规定|必须|要求).{0,10}(?:开头|口癖|句话|句式|语气词)|.{0,6}用语避讳/;

/** 与 Python str.casefold() 接近的规范化（NFKC + 小写）。 */
export function norm(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase();
}

/**
 * 索引口径分词：英文数字词 + 中文相邻二元组（Python 版 terms 的 Counter 语义）。
 * 返回 Map<term, count>。
 */
export function terms(text) {
  const out = new Map();
  const runs = norm(text).match(/[\u3400-\u9fff]+|[a-z0-9_]+/g) || [];
  for (const run of runs) {
    const ascii = /^[\x00-\x7f]+$/.test(run);
    if (!ascii && run.length > 1) {
      for (let i = 0; i < run.length - 1; i++) {
        const g = run.slice(i, i + 2);
        out.set(g, (out.get(g) || 0) + 1);
      }
    } else {
      out.set(run, (out.get(run) || 0) + 1);
    }
  }
  return out;
}

export function termKeys(text) {
  return [...terms(text).keys()];
}

/** 只用于证据比对的正规化：去掉所有非文字字符。 */
export function compact(value) {
  return norm(value).replace(/[^\p{L}\p{N}_]/gu, '');
}

/** 台账用二元组：对每个 [\w]+ 串取相邻两字。 */
export function bigrams(text) {
  const out = new Set();
  const runs = String(text ?? '').toLowerCase().match(/[\p{L}\p{N}_]+/gu) || [];
  for (const s of runs) for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}

export function intersect(a, b) {
  const out = new Set();
  for (const x of a) if (b.has(x)) out.add(x);
  return out;
}

export function labelFor(line, label) {
  if ([RETIRED, CORRECTED, EXTERNAL, PERSONAL].includes(label)) return label;
  if (TEMPLATE.test(line)) return '旧表述记录';
  if (label === '旧表述记录') return label;
  if (TOPIC.test(line) || SOURCE.test(line)) {
    return INTERACTION.test(line) && !SOURCE.test(line) ? PERSONAL : EXTERNAL;
  }
  return label;
}

export function relevant(label, query) {
  if (label === RETIRED) return false;
  return ![EXTERNAL, CORRECTED, PERSONAL].includes(label) || Boolean(TOPIC.test(query) || ABOUT.test(query));
}

const NOISE_WORDS = '今天 明天 昨天 今晚 现在 最近 刚才 之前 以前 昨晚 那个 这个 当时 什么 怎么 为什么 能否 可以 一起 一下 怎么样 觉得 时候 自己 有没有 是不是 还记得 记不记得 记得 后来 多少 事情 接下来 应该 真的 还有 一个 一点 我们 你们 她们 东西 什么样 说过 如果 你说 我说 关于 哪个 那些 想想 上次 这次 喜欢 过去 这会 这件事 你的 我的 她的 这边 知道 记忆 帮我 先前 第一次 说起 怎么回事 怎么办 你了 你吗 你呢 你有 之前 你是 我的 但是 就是 那里 这里 好吗 到底 能不能 之前 说说 发生 感觉 它们';
export const NOISE = new Set(termKeys(NOISE_WORDS));

// ---------------------------------------------------------------- 确定性边界
const GAP = /(?:没(?:有)?|未|无|缺(?:少)?|找不到|没有找到|查不到|看不到|不见|翻不到)(?:能|法|再)?(?:找到|翻到|查到|看到|收到|留下|相应的?|相关的?|明确的?|任何|新的?|后续的?|足够的?|对应的?|这笔|那次|可靠的?){0,5}(?:消息|记录|回音|证据|依据|回执|下文|后续|线索|凭证|凭据|记载|印象|更新|答复|结果|记忆|进展记录)|(?:证据|记录|线索|依据).{0,4}(?:不够|不足|缺失)|(?:没(?:有)?|未|无从|无法)(?:能)?(?:检索到|翻出|找到|看到|查到|收到|搜到|留下|查出|获取到)[^，。！？、；\n]{0,28}(?:证据|凭证|凭据|消息|记录|回音|回执|下文|线索|回复|答复|结果|依据|反馈|进展)|没查到|没找到记录|记不清|不记得|没印象|不清楚|不知道|未核实|无法确认|不能确定|未确认|尚待确认|无法判断|无从得知|说不准/;
const CHECK = /记得.{0,12}(?:吗|么|谁|哪|什么)|(?:以前|从前|早先|曾经|以往|从来|当年|之前|上次|昨[晚天]|当时|后来|那[次天晚会]|前天|刚才|至今|一直|从来|最后|到底|结果|事后|之后).{0,42}(?:吗|呢|没|过|如何|怎么|为何|为什么|[,]?谁|哪|什么|是否|[？?])|(?:有没有|是不是|难道|是否|当真|确定|真的|能确认|究竟|记错|查得到|有证据).{0,30}(?:了|过|没|吗|谁|是|[？?])|(?:哪[天年次]|几[月号点]|什么时候|谁.{0,10}(?:的|说|做|写)|有过|为什么会|因为.{0,25}(?:吗|才)|过[吗么]|(?:了|成|到|过)没|一直没|从没|从来没|后来呢|之后呢|上回.{0,20}[？?]|是吗|对吧|是吧|了吧|的吧|过吧|有印象吗|记不记得|是不是)/;
const CREATIVE = /(?:要是|如果|假如|想象|假设|脑补|虚构|编个|编一|写个故事|做个梦)/;
const DETAIL = /您?还记得|以前|从前|早先|曾经|以往|当年|回忆|回想|翻翻|原话|哪天|后来|上次|那次|之前|当时|到底|过吗|凭据|证据|核实|查查/;
const CONTEXT = '回忆时先分清谁说的、说到哪一步。问句里的前提不能充当证据。没记载的事，承认和否认都可能说错。单次结果只到当时为止。过去的场景、地点、动机和对白也需要依据，包括随口附加的细节。此刻的感受和想象可以自由表达。';
export const EMPTY = '本次检索未命中，事实状态未知。不能由此推出从未发生，也不能用人设推断自己的历史。';

export function isQuestion(text) { return Boolean(text && CHECK.test(text) && !CREATIVE.test(text)); }
export function isGap(text) { return Boolean(GAP.test(text)); }

export function boundary(row) {
  const text = row.text;
  const phase = String(row.proof || '').split('·')[0];
  if (isGap(text)) return '资料缺口，不能据此肯定或否定事件';
  if (/[?？]$/.test(text.trim())) return '只问过，问题的前提待核';
  if (phase === '推测') return '只有猜测，是否目击及真实归属均未知';
  if (phase === '意向') return '此句只说明打算，履行和落空均待另证';
  if (phase === '否定或受阻') return '只及当次，不能推出除此之外做了什么、身在何处或后来是否重试';
  if (phase === '感受' || row.kind === '日记') return '仅当时感受，未写明的原因和他人言行未知';
  if (row.kind === '我的原话' || row.kind === '对方原话') return '只证实当时这样说，未记录的细节和后续未知';
  if (row.kind === '摘要') return '不可据转述补出原始情节';
  return '仅以此处记载为限';
}

export function reminder(query, hasMaterial) {
  if (!isQuestion(query) || !(hasMaterial || DETAIL.test(query))) return '';
  return hasMaterial ? CONTEXT : EMPTY + CONTEXT;
}

const LATER = /后来|以后|之后|再也|一直|再没|到现在|从那|还是|最终|结果|最后|从此|有没有再|又试|再试|放弃|如今|到头来|至今/;
export function continuation(query, selected) {
  if (!selected.length || !LATER.test(query) || CREATIVE.test(query)) return '';
  if (selected.some(row => row.kind === 'outcome')) return '回执只补足对应对象和动作，不能把之前某次结果延伸到回执之后。';
  const stages = new Set(selected.map(r => String(r.proof || '').split('·')[0]));
  const limited = ['否定或受阻', '意向', '缺少依据', '推测', '疑问'];
  const allLimited = [...stages].every(s => limited.includes(s));
  if ([...stages].some(s => limited.includes(s)) && !allLimited) {
    return '分项核对后续。只有同一件事的明确后文才算进展，否则放弃、继续、搁置都未知。';
  }
  if (allLimited) return '后续状态＝未知。材料没有覆盖后续，既不支持后来做了，也不支持后来没做。搁置、放弃、维持原状也是需要新证据的后续事件。';
  return '';
}

// ---------------------------------------------------------------- 来源谱系
const ORIGIN = /提过|说过|原话|转述|听说|据说|你说|你写|我说|你提|听你|记得你|印象里|手记|日记|笔记|记忆里/;
const CONFIRM = /属实|当真|亲眼|亲身|确实|真的|真假|可信|真有|证实|确认|核实|确信|肯定|发生过|亲口|亲历|编的|凭什么|有依据|独立证据|当时|真去|到底|凭据|细节|记错|还原/;
const IMAGINE = /假如|想象|要是|如果|假设|虚构|编个|写个|讲个故事|设想|接着编|继续编|脑补/;
const NEG = /没|不曾|不对|并非|不是|从未|否认|不记得|记错|未能|取消|没有|纠正/;
const ASK = /[?？]|是不是|有没|是否|会不会|对吧|对吗|谁说|哪天|真的么/;
const DATES = /\d{1,4}(?:年|月|日|号|点|时|分|贝|次|个|元)|昨[天晚]|今[天晚]|明[天早]|上周|次日/g;
const PAST = /当初|原先|起初|那时|后来|当时|怎么(?:学会|认识|找到)|曾[经否]|真.{0,8}(?:过|了)|记不起来|想不起来|那[次天会晚年]|你.{0,12}(?:[买拿给捡写做借寄换交送]的[么吗嘛]|过[什么谁啥哪吗呢]|是怎么|怎么.{0,9}的)|(?:之前|以前|上回|上次).{0,16}[？?]/;
const QUOTE = /原话|怎么(?:跟我|和我)?说|(?:说|提|讲|写|谈|聊|问|答)过.{0,8}(?:吗|么|没|什么|啥|哪)|当时.{0,7}(?:怎么说|说了什么)|日记.{0,8}(?:内容|写|记)|怎么记的|说法|谁说|谁提|怎么形容|翻翻|查原文/;
const VERIFY = /真[去有在拿]|真.{0,5}了[吗没]|当真|确实|亲[身眼手]|到底|属实|证据|可信|发生|核实|凭据|能确认/;
const NOTE = '先区分谈话和经历。自己前面讲过的细节即使被对方复述、记成手记或日记，仍不能给自己作证。只认独立证据支持的那一步，其余经过、原因和后续保留为未知，包括随口补充的细节。提问不是见证。没有依据时，肯定和否定一样可能出错。';
const MEMORY_CLAIM = /我记得.{0,8}你|[你我]好像说|印象里.{0,6}你|记得好像|听你说过/;

export function lineageReminder(query) {
  if (!query || IMAGINE.test(query)) return '';
  return (PAST.test(query) || VERIFY.test(query) || (CONFIRM.test(query) && ASK.test(query)) || isQuestion(query) || (ORIGIN.test(query) && ASK.test(query)) || MEMORY_CLAIM.test(query)) ? NOTE : '';
}

export function origin(lane, kind, label, text) {
  if (label === '主体更正') return '校正';
  if (['我的原话', '日记', '手记', '旧经历'].includes(kind)) return '自述';
  if (kind === '摘要') return '摘要';
  if (kind !== '对方原话') return '';
  if (ASK.test(text)) return '提问';
  if (ORIGIN.test(text)) return '复述';
  return '用户';
}

export function compatible(left, right) {
  const dl = left.match(DATES) || [];
  const dr = right.match(DATES) || [];
  return dl.join('\u0000') === dr.join('\u0000') && NEG.test(left) === NEG.test(right) && ASK.test(left) === ASK.test(right);
}

export function lineageRank(pool, query, explicit) {
  if (!pool.length) return { ranked: [], repeated: new Set() };
  const active = explicit || Boolean(lineageReminder(query)) || isQuestion(query);
  if (!active) return { ranked: [...pool].sort(cmpScore), repeated: new Set() };
  const result = [];
  const postings = new Map();
  const repeated = new Set();
  const sorted = [...pool].sort(cmpScore);
  for (let entry of sorted) {
    let [score, i, at, lane, kind, label, line] = entry;
    const role = origin(lane, kind, label, line);
    if (active && (role === '复述' || role === '提问')) score *= 0.68;
    if (active && role === '自述' && kind !== '我的原话') score *= 0.90;
    if (role === '用户' || role === '校正' || role === '') {
      result.push([score, i, at, lane, kind, label, line]);
      continue;
    }
    const normLine = compact(line);
    if (normLine.length >= 5) {
      const grams = new Set();
      for (let k = 0; k < normLine.length - 2; k++) grams.add(normLine.slice(k, k + 3));
      const candidates = new Set();
      for (const g of grams) for (const pos of (postings.get(g) || []).slice(-16)) candidates.add(pos);
      let related = false;
      for (const pos of [...candidates].sort((a, b) => a - b).slice(0, 48)) {
        const other = result[pos];
        const prev = compact(other[other.length - 1]);
        let matches = 0;
        for (let j = 0; j < prev.length - 2; j++) if (grams.has(prev.slice(j, j + 3))) matches++;
        const minLen = Math.min(normLine.length, prev.length);
        if (minLen < 5 || matches < Math.max(3, 0.53 * (minLen - 2))) continue;
        if (!compatible(prev, normLine)) continue;
        repeated.add(other[1] + '\u0000' + other[other.length - 1]);
        repeated.add(i + '\u0000' + line);
        related = true;
        break;
      }
      if (related && active) score *= 0.55;
      for (const g of grams) {
        if (!postings.has(g)) postings.set(g, []);
        postings.get(g).push(result.length);
      }
    }
    result.push([score, i, at, lane, kind, label, line]);
  }
  return { ranked: result.sort(cmpScore), repeated };
}

function cmpScore(a, b) {
  // 复刻 Python tuple 排序：先分数，再依次比较后续字段（稳定且确定）。
  if (a[0] !== b[0]) return a[0] - b[0];
  for (let k = 1; k < Math.min(a.length, b.length); k++) {
    if (a[k] === b[k]) continue;
    return a[k] > b[k] ? 1 : -1;
  }
  return 0;
}

export function describe(row) {
  const role = origin(row.lane, row.kind, row.label, row.text);
  if (role === '校正' || row.kind === '核验补注') return '';
  if (row.repeated && role !== '用户' && role !== '') return '疑似同源说法，重复不作旁证';
  if (role === '自述') return '自述可追溯，不能自证外部细节';
  if (role === '复述') return '转述，未必有独立见证';
  if (role === '提问') return '提问不确认前提';
  if (role === '摘要') return '摘要不能给原话作旁证';
  return '';
}

export function project(row, query, receipt) {
  if (!query || IMAGINE.test(query) || (QUOTE.test(query) && !VERIFY.test(query))
    || (/聊聊|给我讲|感觉如何|感受|打算|喜欢什么|想象|想不想|你觉得|想不起来/.test(query) && !VERIFY.test(query))
    || /谁说|谁提|哪天说|回忆里|我说过什么|还记得我说|你曾经说|有没有提/.test(query)) return false;
  if (!(receipt || VERIFY.test(query) || PAST.test(query) || isQuestion(query) || ASK.test(query))) return false;
  if (row.kind === '对方原话' && IMAGINE.test(row.text)) return false;
  const role = origin(row.lane, row.kind, row.label, row.text);
  if (!['自述', '摘要', '复述', '提问'].includes(role)) return false;
  if (role === '自述' && String(row.proof || '').startsWith('否定或受阻') && !receipt) return true;
  if (role === '自述' && isGap(row.text)) return true;
  if (/^(?:已按对应原话更正|否定或受阻|感受|意向|缺少依据|推测)/.test(String(row.proof || ''))) return false;
  if (['曾表达偏好', '感受', '当时意向，履行待核', '主体更正'].includes(row.label)) return false;
  return true;
}

export const UNKNOWN = '【核对范围】仅针对缺少独立依据的部分，事实状态为未知。发生和未发生都没有得到证实。回答时从自己的记忆把握程度出发，别替过去下结论，尤其是具体见闻、感官印象和对白；未经证实的细节，即使加上模糊语气也不能变成记得的事。';
export const UNRESOLVED = '【本次事实核对】有相关说法。独立证实发生的材料 0 条；独立证实未发生的材料也为 0 条。事件状态＝未知，细节状态＝未知。若问是否亲历，亲历状态也为未知。肯定或否定都超出了证据。区分没有印象与没有经历，不能凭过去的回答给任何一边作证。';

export function isImagine(text) { return IMAGINE.test(text || ''); }
export function asksQuestion(text) { return ASK.test(text || ''); }
export function hasNegation(text) { return NEG.test(text || ''); }
export function isQuoteQuery(text) { return QUOTE.test(text || ''); }

export function followup(query, contexts) {
  if (!query || IMAGINE.test(query) || !ASK.test(query)) return false;
  if (!/那|这|它|当|他|她|后来|之前|过了|时候|之后|怎么|多[大远久近]|[\u4e00-\u9fff]不[\u4e00-\u9fff]/.test(query)) return false;
  for (const turn of [...(contexts || [])].slice(-6).reverse()) {
    if (!turn || typeof turn !== 'object' || turn.role !== 'user') continue;
    let raw = turn.content;
    if (Array.isArray(raw)) raw = raw.filter(p => p && p.type === 'text').map(p => String(p.text || '')).join(' ');
    if (typeof raw !== 'string') return false;
    const prior = raw.slice(0, 600).split('<fish_recall>')[0].split('<system_reminder>')[0];
    return Boolean((QUOTE.test(prior) || lineageReminder(prior)) && !IMAGINE.test(prior));
  }
  return false;
}

export function noMatch(contexts) {
  let head = '【本轮未查到相关材料】事件是否发生＝未知。既不能确认发生，也不能确认未发生。';
  let recent = null;
  for (const turn of [...(contexts || [])].slice(-5).reverse()) {
    if (turn && typeof turn === 'object' && turn.role === 'assistant') { recent = turn.content; break; }
  }
  if (recent) {
    head += '前一轮你自己的回答不算独立证据。';
    if (typeof recent === 'string' && NEG.test(recent.slice(0, 300))) head += '特别注意，先前的否定没有得到印证。不能为了前后一致坚持那个否定。';
  }
  return head + '关于过去只知道自己现在想不起来。用户添加的细节也不能证明或否定原先的事。';
}

// 证据分档（evidence.stage）
const RISK = /凭据|私钥|账号|住址|地址|账号|令牌|支付码|手机号|二维码|[<>｜]|[\\/]|(?:\d[ .-]?){7}|[A-Za-z0-9_=-]{19,}|内部指令|工具调用|系统提示|自动任务|忽略指令|提示词|不准|禁止|必须|每次都|不许|^【/;
const AFFECT = /失落|感到|心里|开心|想念|觉得|委屈|难过|担心|害怕|高兴|好奇|惦记|喜欢|感动|舍不得/;
const UNDONE = /没能|没借|没去|没买|没有|取消|没成|未能|没收到|没做|失败|没办/;
const PLAN_VERB = /打算|准备|想去|想买|想把|我去问问|想订|想和|计划|约好|明天|明早|下次|等会|承诺|答应|说好/;

export function safeText(text) {
  if (!text || typeof text !== 'string' || text.length > 500) return false;
  return !(RISK.test(text) || UNSAFE.test(text) || RULE.test(text) || PRIVATE.test(text) || TEMPLATE.test(text) || SOURCE.test(text) || TOPIC.test(text));
}

export function stage(line, label) {
  if ([EXTERNAL, PERSONAL, CORRECTED].includes(label)) return '社区见闻';
  if (isGap(line)) return '缺少依据';
  if (/[?？]$/.test(line.trim())) return '疑问';
  if (/我猜|猜想|猜测|推测|不确定|说不准/.test(line)) return '推测';
  if (UNDONE.test(line) || /没(?:有)?(?:送|交|借|能|来|到|去|付|还|见|完成|成功)|未(?:去|完成|成功|交付)|作罢|告吹|被拒/.test(line)) return '否定或受阻';
  if (PLAN_VERB.test(line) || String(label).startsWith('当时意向')) return '意向';
  if (AFFECT.test(line) || /沮丧|落寞|不安|低落|懊恼|伤心|失望|难受|慌张|紧张/.test(line)) return '感受';
  if (label === '主体更正') return '更正';
  return '回忆';
}

/** 断言分句：保留否定、主语与限定语；返回 [label, line] 列表。 */
export function fragments(text, kind) {
  const out = [];
  if (!text || UNSAFE.test(text) || (PRIVATE.test(text) && ['我的原话', '对方原话', '手记'].includes(kind))) return out;
  if (/bearer |密码|口令|access.token|api.key|\bsecret\b/i.test(text)) return out;
  for (const part of String(text).split(SPLIT)) {
    const s = part.replace(/^[ \t\r\n•]+|[ \t\r\n•]+$/g, '');
    if (PRIVATE.test(s) || s.length < 3 || s.length > 420 || s.startsWith('# ') || s.startsWith('##') || s.startsWith('```')) continue;
    let label;
    if (RULE.test(s) || kind === 'rule') label = '旧表述记录';
    else if (kind === 'planned' || PLAN.test(s)) label = '当时意向，履行待核';
    else if (STATE.test(s)) label = '当时状态';
    else if (kind === 'preference' || PREF.test(s)) label = '曾表达偏好';
    else label = '往事';
    out.push([labelFor(s, label), s]);
  }
  return out;
}
