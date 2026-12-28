// 设置 → 潮笺：DSH 版的潮笺面板。无需构建，格式与官方客户端插件一致。
// API: /fish-recall/api/*（由宿主半部通过 ctx.webServer 注册）
window.__ModuleLoader__.load({
  id: 'dsh-fish-recall',
  factory(require) {
    const React = require('react')
    const { useEffect, useState, useCallback } = React
    const h = React.createElement
    const API = '/fish-recall/api'
    const ASSET = '/fish-recall/assets'

    const C = {
      text: 'var(--dsw-alias-label-primary, CanvasText)',
      sub: 'var(--dsw-alias-label-secondary, #b8b8c4)',
      faint: 'var(--dsw-alias-label-secondary, #82828c)',
      border: 'color-mix(in srgb, currentColor 16%, transparent)',
      bg: 'var(--dsw-alias-bg-base, Canvas)',
      input: 'var(--dsw-alias-settings-card-fill, Canvas)',
      accent: '#6aa9ff',
      danger: 'var(--dsw-alias-state-error-primary, #ff6b6b)',
      ok: 'var(--dsw-alias-state-success-primary, #59d18b)',
      warn: 'var(--dsw-alias-state-warn-label,#af6500)',
    }
    const S = {
      page: { maxWidth: '860px', color: C.text, paddingBottom: '24px' },
      hero: { display: 'flex', gap: '16px', alignItems: 'center', padding: '16px', borderRadius: '16px', marginBottom: '14px',
        background: 'linear-gradient(135deg, rgba(106,169,255,.16), rgba(143,123,255,.10) 55%, transparent)', border: '1px solid ' + C.border },
      fishImg: { width: '86px', height: '86px', borderRadius: '18px', objectFit: 'cover', flex: '0 0 auto', boxShadow: '0 6px 20px rgba(0,0,0,.25)' },
      title: { fontSize: '16px', fontWeight: 700, margin: 0 },
      subtitle: { fontSize: '12px', color: C.sub, lineHeight: 1.7, margin: '4px 0 0' },
      chip: (on) => ({ display: 'inline-block', marginLeft: '8px', padding: '2px 8px', borderRadius: '999px', fontSize: '11px', fontWeight: 700,
        background: on ? 'rgba(89,209,139,.16)' : 'rgba(141,141,156,.16)', color: on ? C.ok : C.faint }),
      card: { border: '1px solid ' + C.border, borderRadius: '14px', padding: '14px', background: C.bg, marginBottom: '12px' },
      cardTitle: { fontSize: '13px', fontWeight: 700, marginBottom: '4px' },
      hint: { fontSize: '12px', color: C.faint, lineHeight: 1.7, marginBottom: '10px' },
      row: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' },
      grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))', gap: '8px' },
      stat: { border: '1px solid ' + C.border, borderRadius: '12px', padding: '10px 12px', background: C.input },
      statNum: { fontSize: '20px', fontWeight: 800, letterSpacing: '.3px' },
      statLabel: { fontSize: '11px', color: C.faint, marginTop: '2px' },
      label: { fontSize: '12px', color: C.sub, display: 'block', marginBottom: '4px' },
      input: { width: '100%', boxSizing: 'border-box', background: C.input, color: C.text, border: '1px solid ' + C.border, borderRadius: '8px', padding: '7px 9px', fontSize: '12px' },
      btn: { border: '1px solid ' + C.border, background: 'transparent', color: C.text, borderRadius: '8px', padding: '7px 12px', fontSize: '12px', cursor: 'pointer' },
      primary: { border: '1px solid ' + C.accent, background: C.accent, color: '#08111f', borderRadius: '8px', padding: '7px 14px', fontSize: '12px', cursor: 'pointer', fontWeight: 700 },
      toggle: (on) => ({ display: 'flex', alignItems: 'flex-start', gap: '8px', padding: '8px 10px', borderRadius: '10px', border: '1px solid ' + (on ? 'rgba(106,169,255,.55)' : C.border),
        background: on ? 'rgba(106,169,255,.10)' : 'transparent', color: C.text, fontSize: '12px', cursor: 'pointer', textAlign: 'left', flex: '1 1 200px' }),
      dot: (on) => ({ width: '8px', height: '8px', marginTop: '4px', borderRadius: '50%', background: on ? C.ok : C.faint, flex: '0 0 auto' }),
      note: { fontSize: '12px', color: C.ok, minHeight: '18px', lineHeight: 1.6 },
      error: { fontSize: '12px', color: C.danger, minHeight: '18px', lineHeight: 1.6 },
      table: { width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' },
      th: { textAlign: 'left', color: C.faint, fontWeight: 500, padding: '5px 6px', borderBottom: '1px solid ' + C.border },
      td: { padding: '6px', borderBottom: '1px solid ' + C.border, verticalAlign: 'top', lineHeight: 1.6 },
      stage: { display: 'inline-block', padding: '1px 7px', borderRadius: '999px', background: 'rgba(143,123,255,.16)', color: C.text, fontSize: '10.5px', whiteSpace: 'nowrap' },
    }

    async function api(path, options = {}) {
      const init = { method: options.method || 'GET', headers: { 'content-type': 'application/json' }, cache: 'no-store' }
      if (options.body !== undefined) init.body = JSON.stringify(options.body)
      const response = await fetch(API + path, init)
      const raw = await response.text().catch(() => '')
      let data = null
      try { data = raw ? JSON.parse(raw) : null } catch { throw new Error('后端返回的不是 JSON') }
      if (!response.ok || !data || data.status !== 'ok') throw new Error(data && data.error ? data.error : '请求失败 ' + response.status)
      return data.data
    }

    const fmt = (n) => (Number.isFinite(n) ? Number(n).toLocaleString('zh-CN') : '—')

    function Toggle(props) {
      return h('button', { type: 'button', style: S.toggle(props.on), disabled: props.disabled, onClick: props.onClick },
        h('span', { style: S.dot(props.on) }),
        h('span', null, props.label, props.hint ? h('div', { style: { fontSize: '10.5px', color: C.faint, marginTop: '2px' } }, props.hint) : null))
    }
    function Field(props) {
      return h('label', { style: { flex: props.flex || '1 1 190px', minWidth: 0 } },
        h('span', { style: S.label }, props.label),
        h('input', { style: S.input, type: props.type || 'text', value: props.value, placeholder: props.placeholder,
          onChange: (e) => props.onChange(props.type === 'number' ? Number(e.target.value) : e.target.value) }))
    }
    function Stat(props) {
      return h('div', { style: S.stat }, h('div', { style: S.statNum }, fmt(props.value)), h('div', { style: S.statLabel }, props.label))
    }

    function Config({data,form,setForm,busy}) {
      const mode=form.binding?.mode??data.mode
      const groups=data.settings.filter(g=>mode==='外部世界'||g.id!=='world')
      return h('div',null,groups.map(({id,title,description,entries})=>{
        const visible=entries.filter(e=>mode==='外部世界'||!(e.key.startsWith('world_')||e.key==='budget_tool_enabled'))
        return h('details',{key:id,'data-group':id,open:id==='binding'?true:undefined,style:S.card},
          h('summary',{style:{cursor:'pointer',fontWeight:600,fontSize:14}},title,
            h('span',{style:{...S.chip(false),float:'right'}},form[id]?'待保存':visible.length+' 项')),
          h('p',{style:{...S.hint,color:C.sub,marginTop:10}},description),
          h('div',{style:{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,205px),1fr))',gap:12}},
            visible.map(({key,label,type,range,value,configured})=>{
              const path=id+'.'+key
              const edit=v=>setForm(old=>{
                const next={...old,[id]:{...old[id],[key]:v}}
                if(v===undefined)delete next[id][key]
                if(!Object.keys(next[id]).length)delete next[id]
                return next
              })
              const dirty=Object.hasOwn(form[id]||{},key)
              const current=dirty?form[id][key]:(type==='list'?value.join(', '):value??'')
              const common={'data-key':path,'aria-label':label,disabled:busy,id:path}
              if(type==='boolean') return h('div',{key,style:{...S.row,justifyContent:'space-between',padding:'6px 0',fontSize:13}},
                h('label',{htmlFor:path},['diary','plan'].includes(id)&&!key.startsWith('world_')?'纯陪伴 · '+label:label),
                h('button',{...common,type:'button',role:'switch','aria-checked':current,style:{...S.btn,padding:3,width:38,borderRadius:15,background:current?'#346de1':'#848b99'},onClick:()=>edit(!current)},
                h('span',{style:{display:'block',width:16,height:16,borderRadius:'50%',background:'#fff',marginLeft:current?14:0}})))
              const props={...common,style:S.input,value:current,onChange:e=>edit(type==='secret'&&!e.target.value?undefined:e.target.value)}
              return h('div',{key,style:{minWidth:0}},
                h('label',{style:S.label,htmlFor:path},['diary','plan'].includes(id)&&!key.startsWith('world_')?'纯陪伴 · '+label:label,range?' · '+range[0]+'–'+range[1]:null),
                type==='mode'?h('select',props,['纯陪伴','外部世界'].map(x=>h('option',{value:x,key:x},x))):
                h('input',{...props,type:type==='secret'?'password':['date','time','number','url'].includes(type)?type:'text',
                  autoComplete:type==='secret'?'new-password':'off',min:range?.[0],max:range?.[1],step:range?.[2]||1,
                  placeholder:type==='secret'?(dirty?'保存后清除':configured?'已设置，留空保留':'可留空，优先使用环境变量'):''}),
                type==='secret'&&configured?h('button',{style:{...S.btn,marginTop:4},type:'button',disabled:busy,onClick:()=>edit(dirty?undefined:'')},dirty?'撤销修改':'清除此密钥'):null)
            })))
      }))
    }


    function Page() {
      const [data, setData] = useState(null)
      const [form, setForm] = useState(null)
      const [note, setNote] = useState('')
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      const [q, setQ] = useState('')
      const [detail, setDetail] = useState({ rows: [], more: false })
      const [original, setOriginal] = useState(false)

      const adopt = useCallback(d=>{setData(d); setForm({}); setDetail({rows:[], more:false});setQ("")}, [])
      const load = useCallback(async () => {
        try { const d = await api('/status'); adopt(d); setError('') } catch (e) { setError(e.message) }
      }, [adopt])
      useEffect(() => { load() }, [load])
      useEffect(() => { if (!note) return undefined; const t = setTimeout(() => setNote(''), 3000); return () => clearTimeout(t) }, [note])

      const save = async () => {
        setBusy(true); setError(''); setNote('')
        try {
          const patch=structuredClone(form)
          for (const group of data.settings) for (const entry of group.entries) {
            const changes=patch[group.id], k=entry.key
            if(!changes||!Object.hasOwn(changes,k)) continue
            if(entry.type==='number'){
              if(changes[k]==='')throw Error('请填写'+entry.label)
              changes[k]=Number(changes[k])
            }
            if(entry.type==='list')changes[k]=changes[k].split(/[,，\n]/).map(x=>x.trim()).filter(Boolean)
          }
          const d=await api('/settings',{method:'POST',body:patch})
          adopt(d);setNote(d.message||'已保存并生效。')
        } catch(e){setError(e.message)} finally{setBusy(false)}
      }
      const unbind = async () => {
        setBusy(true); setError(''); setNote('')
        try { const d = await api('/unbind', { method: 'POST', body: {} }); adopt(d); setNote('已解除绑定，已有记忆库保留在本机。') }
        catch (e) { setError(e.message) } finally { setBusy(false) }
      }
      const searchDetail = async (offset) => {
        setError('')
        const from = offset || 0
        try {
          const d = await api('/status?detail=1&q=' + encodeURIComponent(q) + '&offset=' + from)
          setDetail({ rows: from === 0 ? d.rows : [...detail.rows, ...d.rows], more: d.more })
        } catch (e) { setError(e.message) }
      }

      if (!data || !form) {
        return h('div', { style: S.page },
          h('div', { style: S.hero },
            h('div', { 'aria-hidden':true, style:{...S.fishImg,backgroundImage:'url('+ASSET+'/daily.webp)',backgroundSize:'300% 200%',backgroundPosition:'50% 0%',backgroundRepeat:'no-repeat'} }),
            h('div', null, h('div', { style: S.title }, '潮笺 · Fish Recall'),
              h('p', { style: S.subtitle }, error ? '加载失败：' + error : '正在读取本机记忆统计…'))),
          h('button', { type: 'button', style: S.btn, onClick: () => { setError(''); load() } }, '重试'))
      }

      const c = data.counts || {}, m = data.metrics || {}
      const on = Boolean(data.configured)
      const recent = Array.isArray(data.recent) ? data.recent : []

      return h('div', { style: S.page },
        h('div', { style: S.hero },
          h('div', { 'aria-hidden':true, style:{...S.fishImg,backgroundImage:'url('+ASSET+'/daily.webp)',backgroundSize:'300% 200%',backgroundPosition:'50% 0%',backgroundRepeat:'no-repeat'} }),
          h('div', { style: { minWidth: 0 } },
            h('div', { style: S.title }, '潮笺 · Fish Recall', h('span', { style: S.chip(on) }, on ? (data.display_name || '已绑定') : '未启用')),
            h('p', { style: S.subtitle }, '从原话和回执找回有出处的记忆。原话与手记分开标注；关键词检索在本机运行，不需要额外密钥或模型。'),
            data.calendar ? h('p', { style: { ...S.subtitle, marginTop: '4px' } },
              data.calendar.birthday ? '角色生日 ' + data.calendar.birthday + ' · ' : '',
              data.calendar.met ? '相识 ' + data.calendar.met + ' · ' : '', '今天 ' + data.calendar.today) : null)),

        h('div', { style: { ...S.row, marginBottom: '12px' } },
          h('button', { type: 'button', style: S.btn, onClick: () => setOriginal(!original) }, original ? '收起原版面板' : '打开原版面板（AstrBot 版式）')),
        original ? h('div', { style: { ...S.card, padding: '0', overflow: 'hidden' } },
          h('iframe', { src: '/fish-recall/panel/', title: '潮笺原版面板', style: { width: '100%', height: '1500px', border: '0', display: 'block', background: '#0f1420' } })) : null,

        h('div', { style: S.card },
          h('div', { style: S.cardTitle }, '收录与检索'),
          h('div', { style: S.grid },
            h(Stat, { label: '独立收录', value: c.new }),
            h(Stat, { label: '有效片段', value: c.fragments }),
            h(Stat, { label: '已归档', value: c.archived }),
            h(Stat, { label: '检索次数', value: m.total }),
            h(Stat, { label: '选中片段', value: m.hits }),
            h(Stat, { label: '排除记录', value: m.blocked })),
          h('div', { style: { ...S.hint, marginTop: '8px', marginBottom: 0 } },
            '最近检索 ' + (data.last_run || '尚无') + ' · 涉及纠正 ' + fmt(m.corrected) + ' 次 · 有原话依据 ' + fmt(m.quotes) + ' 处'
            + (data.last_error ? ' · 最近异常：' + data.last_error : '')),
          recent.length ? h('table', { style: { ...S.table, marginTop: '8px' } },
            h('thead', null, h('tr', null, h('th', { style: S.th }, '时间'), h('th', { style: S.th }, '初筛'), h('th', { style: S.th }, '选中'), h('th', { style: S.th }, '排除'))),
            h('tbody', null, recent.slice(0, 6).map((r, i) => h('tr', { key: i },
              h('td', { style: S.td }, r.at), h('td', { style: S.td }, fmt(r.candidates)), h('td', { style: S.td }, fmt(r.hits)), h('td', { style: S.td }, fmt(r.blocked)))))) : null),

        data.message?h('div',{role:'alert',style:{...S.card,color:C.warn}},data.message):null,
        h(Config,{data,form,setForm,busy}),
        on && data.details_enabled ? h('div', { style: S.card },
          h('div', { style: S.cardTitle }, '原文明细（本机面板）'),
          h('div', { style: S.hint }, '每段最多展示 200 字；归档或过期的内容不会出现；历史文字只证实当时说过，不代表现在。'),
          h('div', { style: { ...S.row, marginBottom: '8px' } },
            h('input', { style: { ...S.input, flex: '1 1 220px', width: 'auto' }, value: q, placeholder: '按文字或记录编号筛选', onChange: (e) => setQ(e.target.value) }),
            h('button', { type: 'button', style: S.primary, onClick: () => searchDetail(0) }, '查询')),
          detail.rows.length ? h('table', { style: S.table },
            h('thead', null, h('tr', null, ['#', '时间', '阶段', '来源', '片段'].map((t) => h('th', { key: t, style: S.th }, t)))),
            h('tbody', null, detail.rows.map((r, i) => h('tr', { key: i },
              h('td', { style: S.td }, '#' + r.id), h('td', { style: S.td }, r.at), h('td', { style: S.td }, h('span', { style: S.stage }, r.stage)),
              h('td', { style: S.td }, r.kind), h('td', { style: S.td }, r.line))))) : h('div', { style: S.hint }, '尚无明细，点击查询读取当前可用片段。'),
          detail.more ? h('div', { style: { marginTop: '8px' } },
            h('button', { type: 'button', style: S.btn, onClick: () => searchDetail(detail.rows.length) }, '更多')) : null) : null,

        h('div', { style: {...S.row,position:'sticky',bottom:0,background:C.bg,padding:12,borderRadius:12,zIndex:3,border:'1px solid '+C.border} },
          h('button', { type: 'button', style: S.primary, disabled: busy, onClick: save }, busy ? '保存中…' : '保存并生效'),
          h('button', { type: 'button', style: S.btn, disabled: busy, onClick: ()=>{if(!Object.keys(form).length||window.confirm('将丢弃还未保存的设置。继续刷新？'))load()} }, '刷新'),
          on ? h('button', { type: 'button', style: S.btn, disabled: busy, onClick: unbind }, '解除绑定') : null,
          h('span',{role:'status',style:error?S.error:{...S.note,color:C.sub}},error || (Object.keys(form).length?'有未保存的修改':note))))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'dsh-fish-recall', order: 72, label: () => '潮笺',
        }, Page))
      },
    }
  },
})


