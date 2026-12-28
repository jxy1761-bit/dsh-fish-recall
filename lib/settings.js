const fields = [
  ["binding", "会话与权限", "在目标会话发送 /recall_bind。收录按会话和人格隔离，时区留空使用本机时区。", [
    ["enabled","启用绑定","boolean"],
    ["owner_session","会话 ID","string"],
    ["persona_id","人格预设 ID","string"],
    ["display_name","面板显示名","string"],
    ["timezone","时区（IANA）","string"]
  ]],
  ["memory", "收录与自动引用", "记录和引用可分别开启。本地数据以明文存储，引用的内容会进入模型上下文。", [
    ["save_turns","保存已完成的对话","boolean"],
    ["inject","自动引用相关记忆","boolean"],
    ["details","允许本机面板显示原文","boolean"],
    ["automatic_limit","自动引用条数上限","number",[1,12]],
    ["tool_limit","主动查找条数上限","number",[1,20]],
    ["budget","正文预算（字符）","number",[500,6000]],
    ["cooldown","同片段冷却（秒）","number",[0,86400]],
    ["metrics_days","统计保留天数","number",[1,365]]
  ]],
  ["tools", "模型工具", "归档需要用户明确请求，并在同一轮先查找记录。归档保留本地原文。", [
    ["lookup","允许主动查找","boolean"],
    ["notes","允许写入手记","boolean"],
    ["archive","允许按请求归档","boolean"],
    ["archive_cooldown","归档冷却（秒）","number",[10,3600]]
  ]],
  ["embedding", "向量检索", "默认使用本地关键词。开启后记忆片段和查询会发送给所选服务。填 OpenAI 兼容根地址，系统会追加 /embeddings。完全无关键词重合时另有 0.72 的保守下限。", [
    ["enabled","启用向量检索","boolean"],
    ["base_url","嵌入服务地址","url"],
    ["model","嵌入模型 ID","string"],
    ["api_key_env","密钥环境变量名","string"],
    ["api_key","嵌入密钥","secret"],
    ["dimensions","维度（0 自动）","number",[0,32768]],
    ["timeout","请求超时（秒）","number",[1,30]],
    ["batch_size","每批片段数","number",[1,32]],
    ["interval","批次间隔（秒）","number",[1,300]],
    ["threshold","候选相似度下限","number",[0,1,0.01]]
  ]],
  ["calendar", "纪念日", "完整日期按年提醒，可留空。", [
    ["enabled","检索时附上相关日期","boolean"],
    ["birthday","角色生日","date"],
    ["met","相识日期","date"]
  ]],
  ["tide", "潮汐联动", "两插件需绑定同一会话与人格，且潮汐端开启联动。仅在外部世界模式读取已核对的回执。", [
    ["enabled","引用潮汐行动回执","boolean"],
    ["history_days","回看天数","number",[1,90]],
    ["timeout","查询超时（秒）","number",[1,30]]
  ]],
  ["peer", "配对统计", "仅共享数字汇总，不传递记忆原文。查询对端与允许对端查看是两项独立授权。直连需设置双方共享的随机令牌（至少 32 位）。", [
    ["enabled","启用配对","boolean"],
    ["url","对端地址","url"],
    ["token_env","令牌环境变量名","string"],
    ["token","配对令牌","secret"],
    ["share","向对端分享匿名统计","boolean"],
    ["timeout","请求超时（秒）","number",[1,30]],
    ["direct","允许使用配对令牌直连","boolean"]
  ]]
];
import {mkdir,rename,rm,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';

export function viewSettings(cfg) {
  return fields.map(([id,title,description,entries]) => ({
    id,title,description,entries:entries.map(([key,label,type,range]) => {
      const value=cfg[id][key];
      return {key,label,type,range,...(type==='secret'?{configured:Boolean(value)}:{value})};
    })
  }));
}

export function validateEndpoint(value) {
  const url = new URL(value);
  const loopback = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash || /[\s\\]/.test(value)) throw new Error('地址须使用 HTTPS，本机可用 HTTP，不含凭据、参数或片段。');
}

export function readSettings(cfg, patch) {
  const next = structuredClone(cfg);
  patch = {...patch};
  for (const key of Object.keys(cfg.binding)) if (Object.hasOwn(patch,key)) {
    if (patch.binding!==undefined && (!patch.binding||typeof patch.binding!=='object'||Array.isArray(patch.binding))) throw new Error('会话配置格式有误。');
    patch.binding = {...patch.binding,[key]:patch[key]};
    delete patch[key];
  }
  for (const [group,changes] of Object.entries(patch)) {
    const schema = fields.find(row=>row[0]===group);
    if (!schema || !changes || typeof changes!=='object' || Array.isArray(changes)) throw new Error('无效的配置分组。');
    for (const [key,raw] of Object.entries(changes)) {
      const field=schema[3].find(row=>row[0]===key);
      if (!field) throw new Error('当前版本不支持此配置项。');
      const [,label,type,range]=field;
      const invalid=()=>{throw new Error(label+' 格式有误。')};
      let value=raw;
      if (type==='boolean') {
        if(typeof value!=='boolean')invalid();
      } else if (type==='number') {
        const [min,max,step=1]=range;
        if(!Number.isFinite(value)||value<min||value>max||(step===1&&!Number.isInteger(value)))throw new Error(label+' 应在 '+min+' 至 '+max+' 之间。');
      } else if(type==='list'){
        if(!Array.isArray(value)||value.length>128||value.some(x=>typeof x!=='string'||!/^[\u4e00-\u9fffA-Za-z0-9_]{1,18}$/.test(x)))invalid();
        value=[...new Set(value)];
      }else{
        if(typeof value!=='string'||value.length>2048||/[\x00-\x1f]/.test(value))invalid();
        value=value.trim();
        if (type==='mode'&&!['纯陪伴','外部世界'].includes(value))invalid();
        if (value && type==='time') {
          if(!/^([01]?\d|2[0-3]):[0-5]\d$/.test(value))invalid();
          value=value.padStart(5,'0');
        }
        if (value && type==='url') {
          try {validateEndpoint(value)} catch {throw new Error(label+' 请使用 HTTPS 或本机 HTTP 地址，不要在地址内放入凭据和参数。')}
          value=value.replace(/\/+$/,'');
        }
        if(value && key.endsWith('_env')&&!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value))invalid();
        if(value && key.endsWith('_path') && value.split('/').some(p=>!/^[-\w.~]+$/.test(p)||p==='..'||p==='.'))invalid();
        if(value && type==='date' && (!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value))invalid();
        if(key==='display_name')value=value.slice(0,64);
        if(key==='timezone' && value){try{new Intl.DateTimeFormat('zh-CN',{timeZone:value})}catch{invalid()}}
      }
      next[group][key]=value;
    }
  }
  if(next.world?.state_path && next.world.state_path===next.world.notify_path) throw new Error('状态与通知路径必须不同。');
  if(next.schedule?.bedtime && next.schedule.bedtime===next.schedule.wake) throw new Error('起床与就寝时间不能相同。');
  if(next.outreach?.contact && (!next.outreach.contact_start||!next.outreach.contact_end||next.outreach.contact_start===next.outreach.contact_end))throw new Error('请设置有效的主动联系起止时间。');
  if(next.diary?.world_write && (!next.diary.world_enabled || !next.diary.world_folder))throw new Error('外部世界写入需要单独授权阅读并填写目录。');
  if(next.diary?.write_enabled&&(!next.diary.enabled||!next.diary.folder)) throw new Error('写入前须授权阅读并指定日记目录。');
  if(next.tools.archive && !next.tools.lookup) throw new Error('开启归档需要同时允许主动查找。');
  if(next.embedding?.enabled && (!next.embedding.model||!next.embedding.base_url))throw new Error('请填写嵌入模型和服务地址。');
  const p=next.peer||next.pairing;
  if(p.direct && p.enabled && !/^[!-~]{32,256}$/.test(process.env[p.token_env]||p.token||''))throw new Error('直连需要 32 至 256 位随机令牌。');
  if(next.pairing?.direct&&p.enabled && (!p.node_id || !p.peer_node || p.peer_node===p.node_id))throw new Error('请填写两个不同的节点 ID。');
  if(next.schedule && Boolean(next.schedule.rest_provider)!==Boolean(next.schedule.rest_model)) throw new Error('请同时选择作息提供商和模型。');
  if(next.outreach && Boolean(next.outreach.contact_provider)!==Boolean(next.outreach.contact_model)) throw new Error('请同时选择联系提供商和模型。');
  return next;
}

export async function saveSettings(path,data) {
  const tmp=path+'.'+randomUUID()+'.tmp';
  await mkdir(dirname(path),{recursive:true});
  try {
    await writeFile(tmp,JSON.stringify(data,null,2)+'\n',{encoding:'utf8',mode:0o600,flag:'wx'});
    await rename(tmp,path);
  } finally {await rm(tmp,{force:true})}
}

