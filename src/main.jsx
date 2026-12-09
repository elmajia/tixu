import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { db, uid, getSetting, setSetting } from './lib/db.js';
import { parseWorkbook, buildTemplateWorkbook } from './lib/xlsx.js';
import { now, fmtTime, fmtDate, shuffle, sample, clamp, sameArray, sameOrdered, typeLabel, modeLabel, downloadBlob, normalizeAnswer, escapeHtml } from './lib/utils.js';

const MAX_Q = 200;
const COUNT_PRESETS = [50, 100, 150, 200];

function useHash() {
  const [hash, setHash] = useState(location.hash.slice(1) || '/');
  useEffect(() => {
    const fn = () => setHash(location.hash.slice(1) || '/');
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);
  const nav = (h) => { location.hash = h; };
  const raw = hash || '/';
  const [path, query=''] = raw.split('?');
  const params = new URLSearchParams(query);
  return [path, nav, params];
}

function useLiveQuery(factory, deps, fallback) {
  const [v, setV] = useState(fallback);
  useEffect(() => { let on = true; factory().then(r => { if (on) setV(r); }).catch(console.error); return () => { on = false; }; }, deps);
  return [v, setV];
}

async function listBanks() {
  const banks = await db.banks.orderBy('updatedAt').reverse().toArray();
  const enriched = [];
  for (const b of banks) {
    const total = await db.questions.where('bankId').equals(b.id).count();
    const active = await db.questions.where('[bankId+status]').equals([b.id, 'active']).count();
    enriched.push({ ...b, total, active });
  }
  return enriched;
}

function Icon({ name, size=18 }) {
  const common = { width:size, height:size, viewBox:'0 0 24 24', fill:'none', stroke:'currentColor', strokeWidth:'1.8', strokeLinecap:'round', strokeLinejoin:'round' };
  const p = {
    home:<><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></>,
    bank:<><path d="M4 6h16v12H4z"/><path d="M8 10h8M8 14h5"/></>,
    play:<><circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4z" fill="currentColor" stroke="none"/></>,
    wrong:<><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/></>,
    history:<><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 7v5l3 2"/></>,
    settings:<><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path d="M19 12a7 7 0 0 0-.1-1l2.1-1.6-1.8-3.1-2.4 1a7 7 0 0 0-1.7-1l-.3-2.6h-3.6l-.3 2.6c-.6.2-1.2.6-1.7 1l-2.4-1-1.8 3.1L5.1 11a7 7 0 0 0 0 2l-2.1 1.6 1.8 3.1 2.4-1c.5.4 1.1.8 1.7 1l.3 2.6h3.6l.3-2.6c.6-.2 1.2-.6 1.7-1l2.4 1 1.8-3.1L18.9 13c.1-.3.1-.7.1-1Z"/></>,
    upload:<><path d="M12 16V4"/><path d="m8 8 4-4 4 4"/><path d="M4 20h16"/></>,
    plus:<><path d="M12 5v14M5 12h14"/></>,
    back:<path d="m15 18-6-6 6-6"/>,
    check:<path d="m5 12 4 4 10-10"/>,
    dl:<><path d="M12 4v12"/><path d="m8 12 4 4 4-4"/><path d="M4 20h16"/></>,
    trash:<><path d="M5 7h14"/><path d="M9 7V5h6v2"/><path d="M7 7l1 12h8l1-12"/></>,
    search:<><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></>,
  };
  return <svg {...common}>{p[name] || p.book}</svg>;
}

function Notice({ msg, type='info', onClose }) {
  if (!msg) return null;
  return <div className={`notice ${type==='warn'?'warn':type==='danger'?'danger':''}`} style={{marginBottom:14, display:'flex', justifyContent:'space-between', gap:10}}>
    <span>{msg}</span>{onClose && <button className="btn ghost" style={{padding:'2px 8px'}} onClick={onClose}>知道了</button>}
  </div>;
}

function ImageView({ imageId }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let alive = true; let u = '';
    (async () => {
      if (!imageId) return;
      const img = await db.images.get(imageId);
      if (!img || !alive) return;
      u = URL.createObjectURL(img.blob);
      setUrl(u);
    })();
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [imageId]);
  if (!url) return null;
  return <img className="qimg" src={url} alt="题目图片" loading="lazy" />;
}

function QuestionImages({ ids=[] }) {
  if (!ids || !ids.length) return null;
  return <div style={{display:'flex', flexDirection:'column', gap:8, marginTop:8}}>{ids.map(id => <ImageView key={id} imageId={id} />)}</div>;
}

function hasEnglishContent(q) {
  if (!q) return false;
  return !!(q.stemTextEn || q.analysisTextEn || (q.options||[]).some(o=>o.textEn) || (q.matchItems||[]).some(it=>it.textEn));
}
function pickText(zh, en, showEn) {
  const e = (en||'').trim();
  if (showEn && e) return e;
  return zh || '';
}
function LangToggle({ q, lang, setLang, compact=false }) {
  const has = hasEnglishContent(q);
  const isEn = lang === 'en';
  return <button className="btn" style={{padding: compact?'6px 10px':'8px 12px', fontSize:12}} disabled={!has} onClick={()=>setLang(isEn?'zh':'en')} title={has ? (isEn?'切回中文':'查看英文') : '本题暂无英文'}>
    {isEn ? '查看中文' : '查看英文'}
  </button>;
}

async function getBankStats(bankId) {
  const total = await db.questions.where('bankId').equals(bankId).count();
  const active = await db.questions.where('[bankId+status]').equals([bankId,'active']).count();
  const attempts = await db.attempts.where('bankId').equals(bankId).count();
  const correct = await db.attempts.where('bankId').equals(bankId).filter(a=>a.isCorrect).count();
  const wrong = await db.wrongs.where('bankId').equals(bankId).filter(w => !w.mastered && w.state !== 'ignored' && w.state !== 'mastered').count();
  const due = await db.wrongs.where('bankId').equals(bankId).filter(w => !w.mastered && w.state !== 'ignored' && w.state !== 'mastered' && (!w.nextReviewAt || w.nextReviewAt <= Date.now())).count();
  return { total, active, attempts, correct, wrong, due, accuracy: attempts ? Math.round(correct*1000/attempts)/10 : 0 };
}

async function getOverallStats() {
  const banks = await db.banks.count();
  const total = await db.questions.count();
  const active = await db.questions.where('status').equals('active').count();
  const attempts = await db.attempts.count();
  const correct = await db.attempts.filter(a=>a.isCorrect).count();
  const wrong = await db.wrongs.filter(w=>!w.mastered && w.state !== 'ignored' && w.state !== 'mastered').count();
  return { banks, total, active, attempts, correct, wrong, accuracy: attempts ? Math.round(correct*1000/attempts)/10 : 0 };
}

function App() {
  const [hash, go, hashParams] = useHash();
  const [banks, setBanks] = useState([]);
  const [currentBankId, setCurrentBankId] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [practiceLaunch, setPracticeLaunch] = useState(null); // {mode, questionIds?, l1?,l2?,l3?, count?}
  const refresh = () => setRefreshKey(k=>k+1);

  useEffect(() => { (async () => {
    const bs = await listBanks();
    setBanks(bs);
    let cur = await getSetting('currentBankId', '');
    if (cur && !bs.find(b=>b.id===cur)) cur = '';
    if (!cur && bs[0]) cur = bs[0].id;
    setCurrentBankId(cur);
    if (cur) await setSetting('currentBankId', cur);
  })(); }, [refreshKey]);

  const currentBank = banks.find(b => b.id === currentBankId) || null;
  async function selectBank(id) { setCurrentBankId(id); await setSetting('currentBankId', id); refresh(); }

  const page = hash.startsWith('/practice') ? 'practice'
    : hash.startsWith('/wrong') ? 'wrong'
    : hash.startsWith('/history') ? 'history'
    : hash.startsWith('/questions') ? 'questions'
    : hash.startsWith('/settings') ? 'settings'
    : hash.startsWith('/banks') ? 'banks'
    : 'home';

  const ctx = { banks, currentBank, currentBankId, selectBank, go, refresh, setNotice, setBusy, busy, practiceLaunch, setPracticeLaunch, hashParams };

  return <div className="app">
    <aside className="side">
      <div className="brand">
        <div className="brand-mark"><Icon name="check" size={22} /></div>
        <div><h1>题序</h1><p>OFFLINE PRACTICE</p></div>
      </div>
      <nav className="nav">
        {[
          ['home','/','home','学习总览'],
          ['bank','/banks','banks','题库管理'],
          ['play','/practice','practice','开始练习'],
          ['wrong','/wrong','wrong','错题本'],
          ['history','/history','history','练习记录'],
          ['settings','/settings','settings','备份与设置'],
        ].map(([icon, path, key, label]) => (
          <button key={key} className={page===key?'active':''} onClick={()=>go(path)}><Icon name={icon}/>{label}</button>
        ))}
      </nav>
      <div className="side-foot"><span className="dot"></span>离线本地保存 · 单人使用
        <div style={{marginTop:8}}>建议定期导出备份</div>
      </div>
    </aside>
    <main className="main">
      {notice && <Notice msg={notice.msg} type={notice.type} onClose={()=>setNotice(null)} />}
      {page==='home' && <Home {...ctx} />}
      {page==='banks' && <Banks {...ctx} />}
      {page==='questions' && <Questions {...ctx} />}
      {page==='practice' && <Practice {...ctx} />}
      {page==='wrong' && <WrongBook {...ctx} />}
      {page==='history' && <HistoryPage {...ctx} />}
      {page==='settings' && <Settings {...ctx} />}
    </main>
    <div className="mobile-bar">
      {[['/','home','总览'],['/practice','play','练习'],['/wrong','wrong','错题'],['/settings','settings','设置']].map(([path,icon,label])=>(
        <button key={path} className={hash===path||(path!=='/'&&hash.startsWith(path))?'active':''} onClick={()=>go(path)}>{label}</button>
      ))}
    </div>
  </div>;
}

function Home({ banks, currentBank, currentBankId, go, refresh, setNotice, setBusy }) {
  const [stats, setStats] = useState(null);
  const [bankStats, setBankStats] = useState(null);
  useEffect(() => { (async()=>{ setStats(await getOverallStats()); if(currentBankId) setBankStats(await getBankStats(currentBankId)); else setBankStats(null); })(); }, [currentBankId, banks.length]);
  return <>
    <div className="top">
      <div>
        <h2>把题刷顺，把分稳住</h2>
        <p>离线单人题库练习。导入题库后按章节抽题，错题自动沉淀，记录按题次统计。</p>
      </div>
      <div className="actions">
        <button className="btn" onClick={()=>go('/banks')}><Icon name="bank"/>题库管理</button>
        <button className="btn primary" onClick={()=>go('/practice')} disabled={!currentBank}><Icon name="play"/>开始练习</button>
      </div>
    </div>

    <div className="hero card">
      <div>
        <h3>{currentBank ? `当前题库：${currentBank.name}` : '先导入你的第一个题库'}</h3>
        <p>{currentBank ? '支持按一级/二级/三级章节抽题，单次最多 200 题。练习记录和错题都保存在本机。' : '支持 2668.xlsx 同款模板导入，题干/选项图片可识别。MVP 先支持单选与多选，全对得分。'}</p>
        <div className="meta">
          <span className="pill">单人离线</span>
          <span className="pill">按题次统计正确率</span>
          <span className="pill">支持多题库</span>
          <span className="pill">定期导出备份</span>
        </div>
      </div>
      <div style={{minWidth:220, display:'flex', alignItems:'flex-end', justifyContent:'flex-end'}}>
        {!currentBank ? <button className="btn primary" onClick={()=>go('/banks')}>去导入题库</button>
          : <button className="btn primary" onClick={()=>go('/practice')}>继续练习</button>}
      </div>
    </div>

    <div className="grid stats">
      <div className="card stat"><div className="label">题库数量</div><div className="value">{stats?.banks ?? 0}</div><div className="hint">本机已导入</div></div>
      <div className="card stat"><div className="label">可练习题目</div><div className="value">{stats?.active ?? 0}</div><div className="hint">启用中的题目</div></div>
      <div className="card stat"><div className="label">累计作答题次</div><div className="value">{stats?.attempts ?? 0}</div><div className="hint">按题次统计</div></div>
      <div className="card stat"><div className="label">累计正确率</div><div className="value">{stats?.accuracy ?? 0}%</div><div className="hint">答对 {stats?.correct ?? 0} 题次</div></div>
    </div>

    {currentBank && bankStats && <div className="card panel" style={{marginBottom:20}}>
      <div className="section-title" style={{marginTop:0}}>
        <h3>当前题库概览</h3><span>{currentBank.name}</span>
      </div>
      <div className="grid stats" style={{marginBottom:0}}>
        <div className="stat" style={{padding:'10px 0'}}><div className="label">题目数</div><div className="value" style={{fontSize:24}}>{bankStats.total}</div></div>
        <div className="stat" style={{padding:'10px 0'}}><div className="label">可练习</div><div className="value" style={{fontSize:24}}>{bankStats.active}</div></div>
        <div className="stat" style={{padding:'10px 0'}}><div className="label">作答题次 / 正确率</div><div className="value" style={{fontSize:24}}>{bankStats.attempts} / {bankStats.accuracy}%</div></div>
        <div className="stat" style={{padding:'10px 0'}}><div className="label">待巩固错题</div><div className="value" style={{fontSize:24}}>{bankStats.wrong}</div><div className="small muted">今日到期 {bankStats.due || 0}</div></div>
      </div>
    </div>}

    <div className="section-title">
      <h3>我的题库</h3><span>{banks.length} 个</span>
    </div>
    {banks.length === 0 ? <div className="card empty"><h4>还没有题库</h4><p>导入 2668.xlsx 或使用模板新建题库后开始练习。</p><div style={{marginTop:16}}><button className="btn primary" onClick={()=>go('/banks')}>导入题库</button></div></div>
    : <div className="grid bank-grid">
      {banks.map(b => <div className="card bank" key={b.id} onClick={()=>{ selectBank(b.id); go('/questions'); }}>
        <div className="row" style={{justifyContent:'space-between'}}>
          <span className="tag">{b.id===currentBankId?'当前使用':'题库'}</span>
          <span className="small muted">{fmtDate(b.updatedAt)}</span>
        </div>
        <div className="name">{b.name}</div>
        <div className="sub">{b.sourceFileName ? `来源：${b.sourceFileName}` : '本地题库，可导入更新'}</div>
        <div className="foot"><span>{b.total} 题 · {b.active} 可练习</span><span>进入 →</span></div>
      </div>)}
    </div>}
  </>;
}

function Banks({ banks, currentBankId, selectBank, go, refresh, setNotice }) {
  const [name, setName] = useState('');
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState(null);
  const [targetBankId, setTargetBankId] = useState('__new__');
  const [mode, setMode] = useState('merge'); // merge | replace
  const fileRef = useRef();

  useEffect(()=>{ if (currentBankId) setTargetBankId(currentBankId); }, [currentBankId]);

  async function createBank() {
    const n = name.trim(); if (!n) return;
    const b = { id: uid('bank'), name: n, createdAt: now(), updatedAt: now(), sourceFileName: '' };
    await db.banks.add(b);
    setName(''); await selectBank(b.id); refresh(); setNotice({msg:'题库已创建'});
  }

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true); setReport(null);
    try {
      const bankId = targetBankId === '__new__' ? uid('bank') : targetBankId;
      const buf = await file.arrayBuffer();
      const parsed = await parseWorkbook(buf, { bankId });
      setReport({ ...parsed, fileName: file.name, bankId, targetIsNew: targetBankId === '__new__' });
    } catch (err) {
      console.error(err);
      setNotice({ type:'danger', msg: '导入失败：' + (err.message || err) });
    } finally { setImporting(false); }
  }

  async function confirmImport() {
    if (!report) return;
    setImporting(true);
    try {
      let bankId = report.bankId;
      let bankName = '';
      if (report.targetIsNew) {
        bankName = name.trim() || report.fileName.replace(/\.xlsx?$/i,'') || '导入题库';
        await db.banks.add({ id: bankId, name: bankName, createdAt: now(), updatedAt: now(), sourceFileName: report.fileName });
      } else {
        const b = await db.banks.get(bankId);
        if (!b) throw new Error('目标题库不存在');
        bankName = b.name;
        if (mode === 'replace') {
          await db.questions.where('bankId').equals(bankId).delete();
          await db.images.where('bankId').equals(bankId).delete();
          await db.wrongs.where('bankId').equals(bankId).delete();
          // keep attempts? replace means replace questions; keep attempts would dangle; safer clear
          await db.attempts.where('bankId').equals(bankId).delete();
          await db.sessions.where('bankId').equals(bankId).delete();
        }
        await db.banks.update(bankId, { updatedAt: now(), sourceFileName: report.fileName || b.sourceFileName });
      }

      // store images
      if (report.imageAssets.length) await db.images.bulkPut(report.imageAssets);

      // merge/upsert questions by id
      if (mode === 'merge' && !report.targetIsNew) {
        const existing = await db.questions.where('bankId').equals(bankId).toArray();
        const map = new Map(existing.map(q => [q.id, q]));
        const puts = [];
        for (const q of report.questions) {
          const old = map.get(q.id);
          puts.push(old ? { ...old, ...q, bankId, createdAt: old.createdAt || now(), updatedAt: now() } : { ...q, bankId, createdAt: now(), updatedAt: now() });
        }
        await db.questions.bulkPut(puts);
      } else {
        const puts = report.questions.map(q => ({ ...q, bankId, createdAt: now(), updatedAt: now() }));
        await db.questions.bulkPut(puts);
      }

      await selectBank(bankId);
      setReport(null); setName(''); refresh();
      setNotice({ msg: `导入完成：${report.summary.parsed} 题，图片 ${report.summary.images} 张，跳过 ${report.summary.skipped} 行。` });
    } catch (err) {
      console.error(err); setNotice({ type:'danger', msg: '保存失败：' + (err.message || err) });
    } finally { setImporting(false); }
  }

  async function downloadTemplate() {
    const blob = await buildTemplateWorkbook();
    downloadBlob(blob, '题序-题库导入模板-v3-含英文.xlsx');
  }

  async function removeBank(id) {
    const b = banks.find(x=>x.id===id); if(!b) return;
    if (!confirm(`确定删除题库“${b.name}”？题目、记录、错题将一并删除，且不可恢复。`)) return;
    await db.questions.where('bankId').equals(id).delete();
    await db.images.where('bankId').equals(id).delete();
    await db.attempts.where('bankId').equals(id).delete();
    await db.wrongs.where('bankId').equals(id).delete();
    await db.sessions.where('bankId').equals(id).delete();
    await db.banks.delete(id);
    const remain = banks.filter(x=>x.id!==id);
    const next = remain[0]?.id || '';
    await setSetting('currentBankId', next);
    refresh(); setNotice({msg:'题库已删除'});
  }

  return <>
    <div className="top">
      <div><h2>题库管理</h2><p>导入 xlsx 题库（兼容 2668 模板），支持多题库、更新勘误和备份。</p></div>
      <div className="actions">
        <button className="btn" onClick={downloadTemplate}><Icon name="dl"/>下载导入模板</button>
      </div>
    </div>

    <div className="card panel" style={{marginBottom:18}}>
      <div className="section-title" style={{marginTop:0}}><h3>导入题库</h3><span>支持 .xlsx，题干/选项可含图片</span></div>
      <div className="form-grid">
        <div className="field">
          <label>导入到</label>
          <select value={targetBankId} onChange={e=>setTargetBankId(e.target.value)}>
            <option value="__new__">＋ 新建题库</option>
            {banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <div className="help">选择已有题库可按题目ID更新勘误。</div>
        </div>
        <div className="field">
          <label>{targetBankId==='__new__' ? '新题库名称（可选）' : '导入模式'}</label>
          {targetBankId==='__new__'
            ? <input value={name} onChange={e=>setName(e.target.value)} placeholder="默认使用文件名" />
            : <select value={mode} onChange={e=>setMode(e.target.value)}>
                <option value="merge">按题目ID合并更新（推荐，保留记录）</option>
                <option value="replace">整库替换（清空该题库题目与记录）</option>
              </select>}
          <div className="help">{targetBankId==='__new__' ? '留空则使用文件名。' : mode==='merge' ? '同ID更新题目内容，不删除历史作答；无ID的新题会新增。' : '会清空该题库的题目/记录/错题，请先导出备份。'}</div>
        </div>
      </div>
      <div className="divider"></div>
      <div className="row">
        <input ref={fileRef} type="file" accept=".xlsx,.xlsm" style={{display:'none'}} onChange={onFile} />
        <button className="btn primary" onClick={()=>fileRef.current?.click()} disabled={importing}><Icon name="upload"/>{importing?'解析中...':'选择 xlsx 文件'}</button>
        <span className="small muted">兼容 2668 模板字段：题型、题目、答案A-F、正确答案、解析、一级/二级章节、难易程度。</span>
      </div>

      {report && <div style={{marginTop:18}}>
        <div className="notice" style={{marginBottom:12}}>
          <div><strong>解析完成：</strong>{report.fileName} · 识别 {report.summary.parsed} 题（单选 {report.summary.single} / 多选 {report.summary.multiple}{report.summary.matching ? ` / 匹配 ${report.summary.matching}` : ''}）· 图片 {report.summary.images} 张 · 含英文 {report.summary.withEnglish || 0} 题 · 跳过 {report.summary.skipped} 行</div>
        </div>
        {report.errors.length > 0 && <div className="notice warn" style={{marginBottom:12}}>
          <div><strong>有 {report.errors.length} 行未导入：</strong>
            <ul style={{margin:'8px 0 0 18px', padding:0}}>
              {report.errors.slice(0,8).map((er,i)=><li key={i}>第 {er.row} 行：{er.messages.join('；')}{er.stem?`（${er.stem}）`:''}</li>)}
              {report.errors.length>8 && <li>...还有 {report.errors.length-8} 条</li>}
            </ul>
          </div>
        </div>}
        {report.warnings.length > 0 && <div className="notice warn" style={{marginBottom:12}}>{report.warnings.slice(0,3).join('；')}</div>}
        <div className="row">
          <button className="btn primary" onClick={confirmImport} disabled={importing || report.summary.parsed===0}>{importing?'保存中...':'确认导入'}</button>
          <button className="btn" onClick={()=>setReport(null)}>取消</button>
        </div>
      </div>}
    </div>

    <div className="section-title"><h3>已有题库</h3><span>{banks.length} 个</span></div>
    <div className="grid bank-grid">
      {banks.map(b => <div className="card bank" key={b.id} style={{cursor:'default'}}>
        <div className="row" style={{justifyContent:'space-between'}}>
          <span className="tag">{b.id===currentBankId?'当前使用':'题库'}</span>
          <div className="row" style={{gap:6}}>
            {b.id!==currentBankId && <button className="btn" style={{padding:'6px 10px'}} onClick={()=>selectBank(b.id)}>设为当前</button>}
            <button className="btn danger" style={{padding:'6px 10px'}} onClick={()=>removeBank(b.id)}><Icon name="trash" size={14}/></button>
          </div>
        </div>
        <div className="name">{b.name}</div>
        <div className="sub">{b.sourceFileName ? `来源：${b.sourceFileName}` : '本地题库'}<br/>更新：{fmtTime(b.updatedAt)}</div>
        <div className="foot">
          <span>{b.total} 题 · {b.active} 可练习</span>
          <button className="btn ghost" style={{padding:'4px 0'}} onClick={()=>{selectBank(b.id); go('/questions');}}>查看题目 →</button>
        </div>
      </div>)}
      {banks.length===0 && <div className="card empty"><h4>暂无题库</h4><p>选择 xlsx 文件导入，或先下载模板。</p></div>}
    </div>
  </>;
}

function Questions({ currentBank, currentBankId, go, refresh, setNotice }) {
  const [qs, setQs] = useState([]);
  const [kw, setKw] = useState('');
  const [f1, setF1] = useState(''); const [f2, setF2] = useState(''); const [f3, setF3] = useState('');
  const [type, setType] = useState('');
  const [only, setOnly] = useState('all'); // all active
  const [langs, setLangs] = useState({});
  const setLang = (id, lang) => setLangs(m => ({...m, [id]: lang}));
  useEffect(()=>{ (async()=>{
    if(!currentBankId){ setQs([]); return; }
    const list = await db.questions.where('bankId').equals(currentBankId).toArray();
    list.sort((a,b)=>(a.level1||'').localeCompare(b.level1||'zh') || (a.level2||'').localeCompare(b.level2||'zh') || (a.sourceRow||0)-(b.sourceRow||0));
    setQs(list);
  })(); }, [currentBankId]);

  const levels = useMemo(()=>{
    const l1 = Array.from(new Set(qs.map(q=>q.level1).filter(Boolean)));
    const l2 = Array.from(new Set(qs.filter(q=>!f1||q.level1===f1).map(q=>q.level2).filter(Boolean)));
    const l3 = Array.from(new Set(qs.filter(q=>(!f1||q.level1===f1)&&(!f2||q.level2===f2)).map(q=>q.level3).filter(Boolean)));
    return { l1,l2,l3 };
  }, [qs,f1,f2]);

  const filtered = useMemo(()=>qs.filter(q=>{
    if (only==='active' && q.status!=='active') return false;
    if (type && q.type!==type) return false;
    if (f1 && q.level1!==f1) return false;
    if (f2 && q.level2!==f2) return false;
    if (f3 && q.level3!==f3) return false;
    if (kw) {
      const s = kw.toLowerCase();
      const hay = [q.stemText, q.analysisText, ...(q.options||[]).map(o=>o.text), q.level1,q.level2,q.level3].join('\n').toLowerCase();
      if (!hay.includes(s)) return false;
    }
    return true;
  }), [qs, only,type,f1,f2,f3,kw]);

  async function delQuestion(q) {
    if (!confirm('确定删除这道题？相关错题记录也会移除。')) return;
    await db.questions.delete(q.id);
    await db.wrongs.where('[bankId+questionId]').equals([q.bankId,q.id]).delete();
    setQs(list=>list.filter(x=>x.id!==q.id));
  }
  async function toggleStatus(q) {
    const status = q.status==='active' ? 'disabled' : 'active';
    await db.questions.update(q.id, { status, updatedAt: now() });
    setQs(list=>list.map(x=>x.id===q.id?{...x,status}:x));
  }

  if (!currentBank) return <div className="card empty"><h4>请先选择题库</h4><p>去题库管理导入或选择一个题库。</p><div style={{marginTop:16}}><button className="btn primary" onClick={()=>go('/banks')}>题库管理</button></div></div>;

  return <>
    <div className="top">
      <div><h2>题目管理</h2><p>{currentBank.name} · 共 {qs.length} 题，当前筛选 {filtered.length} 题</p></div>
      <div className="actions"><button className="btn" onClick={()=>go('/practice')}><Icon name="play"/>去练习</button></div>
    </div>

    <div className="card panel" style={{marginBottom:16}}>
      <div className="toolbar">
        <input className="grow" placeholder="搜索题干/选项/解析..." value={kw} onChange={e=>setKw(e.target.value)} />
        <select value={type} onChange={e=>setType(e.target.value)}><option value="">全部题型</option><option value="single">单选</option><option value="multiple">多选</option><option value="matching">匹配</option></select>
        <select value={f1} onChange={e=>{setF1(e.target.value); setF2(''); setF3('');}}><option value="">全部一级章节</option>{levels.l1.map(v=><option key={v} value={v}>{v}</option>)}</select>
        <select value={f2} onChange={e=>{setF2(e.target.value); setF3('');}} disabled={!f1}><option value="">全部二级章节</option>{levels.l2.map(v=><option key={v} value={v}>{v}</option>)}</select>
        <select value={f3} onChange={e=>setF3(e.target.value)} disabled={!f2}><option value="">全部三级章节</option>{levels.l3.map(v=><option key={v} value={v}>{v}</option>)}</select>
        <select value={only} onChange={e=>setOnly(e.target.value)}><option value="all">全部状态</option><option value="active">仅启用</option></select>
      </div>
      <div className="small muted">提示：勘误建议在 Excel 中修改后按“题目ID合并更新”重新导入；MVP 先提供删除/启停。匹配题会自动从 2668 的“题干+[]+尾部A/B/C描述”格式识别（参考知练方式）。</div>
    </div>

    <div className="list">
      {filtered.slice(0, 200).map((q, idx) => {
        const lang = langs[q.id] || 'zh';
        const showEn = lang === 'en';
        const stem = pickText(q.stemText || '(图片题)', q.stemTextEn, showEn);
        return <div className="q-item" key={q.id}>
        <div className="q-head">
          <div style={{flex:1}}>
            <div className="q-meta" style={{marginBottom:8}}>
              <span className="tag gray">{typeLabel(q.type)}</span>
              {q.status!=='active' && <span className="tag warn">停用</span>}
              {q.level1 && <span className="tag">{q.level1}</span>}
              {q.level2 && <span className="tag gray">{q.level2}</span>}
              {q.level3 && <span className="tag gray">{q.level3}</span>}
              {showEn && <span className="tag">英文显示</span>}
            </div>
            <div className="q-title">{idx+1}. {stem}</div>
            <QuestionImages ids={q.stemImages} />
          </div>
          <LangToggle q={q} lang={lang} setLang={(l)=>setLang(q.id,l)} compact />
        </div>
        {q.type === 'matching' ? <div className="q-opts">
          <div className="notice" style={{marginBottom:6}}>匹配题：按编号逐项对应候选项（练习时逐项选择）。</div>
          {(q.matchItems||[]).map((it,i)=>(<div key={it.id||i} className="opt correct">
            <span className="k">{it.label}.</span>
            <div style={{flex:1}}>
              <div>{pickText(it.text, it.textEn, showEn)}</div>
              <div className="small muted" style={{marginTop:6}}>正确：{it.answer} · {pickText((q.options||[]).find(o=>o.key===it.answer)?.text||'', (q.options||[]).find(o=>o.key===it.answer)?.textEn||'', showEn)}</div>
            </div>
          </div>))}
          <div className="small muted" style={{marginTop:8}}>候选项：{(q.options||[]).map(o=>`${o.key}. ${pickText(o.text,o.textEn,showEn)}`).join(' / ')}</div>
        </div> : <div className="q-opts">
          {(q.options||[]).map(o => <div key={o.key} className={`opt ${(q.answer||[]).includes(o.key)?'correct':''}`}>
            <span className="k">{o.key}.</span>
            <div style={{flex:1}}>
              <div>{pickText(o.text, o.textEn, showEn)}</div>
              <QuestionImages ids={o.images} />
            </div>
          </div>)}
        </div>}
        {(q.analysisText || q.analysisTextEn || (q.analysisImages&&q.analysisImages.length)) ? <div className="feedback" style={{marginTop:12}}><h4>解析</h4><div style={{whiteSpace:'pre-wrap'}}>{pickText(q.analysisText, q.analysisTextEn, showEn) || '(暂无解析)'}</div><QuestionImages ids={q.analysisImages} /></div> : null}
        <div className="row" style={{marginTop:12, justifyContent:'space-between'}}>
          <span className="small muted">ID: {q.id} · 答案：{(q.answer||[]).join('')}</span>
          <div className="row">
            <button className="btn" onClick={()=>toggleStatus(q)}>{q.status==='active'?'停用':'启用'}</button>
            <button className="btn danger" onClick={()=>delQuestion(q)}>删除</button>
          </div>
        </div>
      </div>; })}
      {filtered.length > 200 && <div className="notice">为保证性能，仅展示前 200 条筛选结果；请继续缩小筛选范围。</div>}
      {filtered.length===0 && <div className="card empty"><h4>没有匹配的题目</h4><p>调整筛选条件或先导入题库。</p></div>}
    </div>
  </>;
}

function Practice({ currentBank, currentBankId, go, setNotice, practiceLaunch, setPracticeLaunch }) {
  const [all, setAll] = useState([]);
  const [mode, setMode] = useState('random');
  const [l1, setL1] = useState(''); const [l2, setL2] = useState(''); const [l3, setL3] = useState('');
  const [count, setCount] = useState(50);
  const [customCount, setCustomCount] = useState('50');
  const [session, setSession] = useState(null); // active session in memory
  const [loading, setLoading] = useState(false);

  useEffect(()=>{ (async()=>{
    if(!currentBankId){ setAll([]); return; }
    const list = await db.questions.where('[bankId+status]').equals([currentBankId,'active']).toArray();
    setAll(list);
  })(); }, [currentBankId]);

  useEffect(()=>{
    if (!practiceLaunch) return;
    if (practiceLaunch.mode) setMode(practiceLaunch.mode);
    if (practiceLaunch.l1 !== undefined) setL1(practiceLaunch.l1);
    if (practiceLaunch.l2 !== undefined) setL2(practiceLaunch.l2);
    if (practiceLaunch.l3 !== undefined) setL3(practiceLaunch.l3);
    if (practiceLaunch.count) { setCount(clamp(practiceLaunch.count,1,MAX_Q)); setCustomCount(String(clamp(practiceLaunch.count,1,MAX_Q))); }
  }, [practiceLaunch]);

  const levels = useMemo(()=>{
    const L1 = Array.from(new Set(all.map(q=>q.level1).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'zh'));
    const L2 = Array.from(new Set(all.filter(q=>!l1||q.level1===l1).map(q=>q.level2).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'zh'));
    const L3 = Array.from(new Set(all.filter(q=>(!l1||q.level1===l1)&&(!l2||q.level2===l2)).map(q=>q.level3).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'zh'));
    return {L1,L2,L3};
  }, [all,l1,l2]);

  const pool = useMemo(()=>{
    return all.filter(q=>{
      if (l1 && q.level1!==l1) return false;
      if (l2 && q.level2!==l2) return false;
      if (l3 && q.level3!==l3) return false;
      return true;
    });
  }, [all,l1,l2,l3]);

  const [wrongPoolCount, setWrongPoolCount] = useState(0);
  const [reviewPoolCount, setReviewPoolCount] = useState(0);
  useEffect(()=>{ (async()=>{
    if(!currentBankId){ setWrongPoolCount(0); setReviewPoolCount(0); return; }
    const ws = await db.wrongs.where('bankId').equals(currentBankId).toArray();
    const t = now();
    const activeWrong = ws.filter(w=>!w.mastered && w.state !== 'ignored' && w.state !== 'mastered');
    const due = activeWrong.filter(w=>!w.nextReviewAt || w.nextReviewAt <= t);
    const inScope = (arr) => {
      if (!l1 && !l2 && !l3) return arr.length;
      const ids = new Set(arr.map(w=>w.questionId));
      return pool.filter(q=>ids.has(q.id)).length;
    };
    setWrongPoolCount(inScope(activeWrong));
    setReviewPoolCount(inScope(due));
  })(); }, [currentBankId, pool, l1,l2,l3]);

  const available = mode==='wrong' ? wrongPoolCount : mode==='review' ? reviewPoolCount : pool.length;

  function setCountSafe(v) {
    const n = clamp(Number(v)||0, 1, MAX_Q);
    setCount(n); setCustomCount(String(n));
  }

    async function start(launchOverride=null) {
    if (!currentBankId) return;
    setLoading(true);
    try {
      const useMode = launchOverride?.mode || mode;
      const scopeL1 = launchOverride?.l1 ?? l1;
      const scopeL2 = launchOverride?.l2 ?? l2;
      const scopeL3 = launchOverride?.l3 ?? l3;
      let candidates = all.filter(q=>{
        if (scopeL1 && q.level1!==scopeL1) return false;
        if (scopeL2 && q.level2!==scopeL2) return false;
        if (scopeL3 && q.level3!==scopeL3) return false;
        return true;
      });
      if (launchOverride?.questionIds?.length) {
        const idSet = new Set(launchOverride.questionIds);
        candidates = candidates.filter(q=>idSet.has(q.id));
      } else if (useMode === 'wrong' || useMode === 'review') {
        const ws = await db.wrongs.where('bankId').equals(currentBankId).toArray();
        const t = now();
        const filteredWs = ws.filter(w => {
          if (w.state === 'ignored') return false;
          if (useMode === 'wrong') return !w.mastered && w.state !== 'mastered';
          return !w.mastered && w.state !== 'mastered' && (!w.nextReviewAt || w.nextReviewAt <= t);
        });
        const idSet = new Set(filteredWs.map(w=>w.questionId));
        candidates = candidates.filter(q=>idSet.has(q.id));
        const wMap = new Map(filteredWs.map(w=>[w.questionId,w]));
        candidates.sort((a,b)=>{
          const wa=wMap.get(a.id), wb=wMap.get(b.id);
          const da=(wa?.nextReviewAt||0), dbb=(wb?.nextReviewAt||0);
          if (da!==dbb) return da-dbb;
          return (wb?.errorCount||0)-(wa?.errorCount||0);
        });
      }
      if (candidates.length === 0) { setNotice({type:'warn', msg: launchOverride?.questionIds?.length ? '所选题目当前不可练习（可能已停用/不在当前题库）。' : ((useMode==='wrong'||useMode==='review') ? '当前筛选下没有待复习/待巩固错题。' : '当前筛选下没有可练习题目。')}); return; }
      const want = launchOverride?.count || Number(customCount) || count || 20;
      const n = clamp(want, 1, Math.min(MAX_Q, candidates.length));
      let pickedBase = [];
      if (useMode === 'review') pickedBase = candidates.slice(0, n);
      else if (useMode === 'chapter' || launchOverride?.questionIds?.length) pickedBase = candidates.slice(0, n);
      else pickedBase = sample(candidates, n);
      const picked = pickedBase.map(q => ({ ...q, optionOrder: q.type==='matching' ? (q.options||[]).map(o=>o.key) : shuffle((q.options||[]).map(o=>o.key)) }));
      const sess = {
        id: uid('sess'),
        bankId: currentBankId,
        mode: (launchOverride?.mode || mode),
        filters: { l1: (launchOverride?.l1 ?? l1), l2: (launchOverride?.l2 ?? l2), l3: (launchOverride?.l3 ?? l3) },
        createdAt: now(),
        questions: picked,
        index: 0,
        answers: {}, // qid -> [keys]
        submitted: {}, // qid -> bool
        results: {}, // qid -> bool
      };
      await db.sessions.put({ id:sess.id, bankId:currentBankId, mode, filters:sess.filters, createdAt:sess.createdAt, total:n, done:0, correct:0, finishedAt:null });
      setSession(sess);
    } finally { setLoading(false); }
  }

if (!currentBank) return <div className="card empty"><h4>请先选择题库</h4><p>导入 2668.xlsx 后即可按章节抽题练习。</p><div style={{marginTop:16}}><button className="btn primary" onClick={()=>go('/banks')}>去导入</button></div></div>;

  if (session) return <PracticeSession session={session} setSession={setSession} go={go} setNotice={setNotice} bankName={currentBank.name} />;

  return <>
    <div className="top">
      <div><h2>开始练习</h2><p>{currentBank.name} · 先选范围，再开始；单次最多 {MAX_Q} 题。</p></div>
    </div>

    <div className="setup-layout">
      <div className="card panel">
        <div className="field">
          <label>练习模式</label>
          <div className="chips">
            {[
              ['random','随机练习','从筛选范围随机抽题'],
              ['chapter','章节练习','按章节顺序/范围抽题'],
              ['review','今日复习','优先练到期错题（间隔复习）'],
              ['wrong','错题练习','只练当前范围待巩固错题'],
            ].map(([k,lab])=>(
              <button key={k} className={`chip ${mode===k?'active':''}`} onClick={()=>setMode(k)}>{lab}</button>
            ))}
          </div>
          <div className="help">{mode==='random'?'随机抽取，适合快速刷题。':mode==='chapter'?'按所选章节范围抽题（按题库顺序优先）。':mode==='review'?'按到期时间优先抽取待复习错题，答错会提前再出现。':'只从当前章节范围内的待巩固错题中抽取。'}</div>
        </div>

        <div className="divider"></div>
        <div className="form-grid">
          <div className="field">
            <label>一级章节</label>
            <select value={l1} onChange={e=>{setL1(e.target.value); setL2(''); setL3('');}}>
              <option value="">全部一级章节</option>
              {levels.L1.map(v=><option key={v} value={v}>{v}</option>)}
            </select>
          </div>
          <div className="field">
            <label>二级章节</label>
            <select value={l2} onChange={e=>{setL2(e.target.value); setL3('');}} disabled={!l1 && levels.L2.length>200}>
              <option value="">{l1?'全部二级章节（含当前一级）':'全部二级章节'}</option>
              {levels.L2.map(v=><option key={v} value={v}>{v}</option>)}
            </select>
          </div>
          <div className="field">
            <label>三级章节（预留）</label>
            <select value={l3} onChange={e=>setL3(e.target.value)} disabled={!l2 && levels.L3.length>200}>
              <option value="">{l2?'全部三级章节（含当前二级）':'全部三级章节'}</option>
              {levels.L3.map(v=><option key={v} value={v}>{v}</option>)}
            </select>
          </div>
          <div className="field">
            <label>抽题数量（最大 {MAX_Q}）</label>
            <input type="number" min="1" max={MAX_Q} value={customCount} onChange={e=>{setCustomCount(e.target.value); const n=Number(e.target.value); if(n) setCount(clamp(n,1,MAX_Q));}} />
            <div className="help">可直接输入数字，例如 30。</div>
          </div>
        </div>

        <div className="field" style={{marginTop:14}}>
          <label>快捷数量</label>
          <div className="chips">
            {COUNT_PRESETS.map(n => <button key={n} className={`chip ${Number(customCount)===n?'active':''}`} onClick={()=>setCountSafe(n)}>{n} 题</button>)}
          </div>
        </div>
      </div>

      <div className="card panel sticky">
        <div className="section-title" style={{marginTop:0}}><h3>抽题预览</h3><span>{modeLabel(mode)}</span></div>
        <div style={{fontSize:13, color:'#56706c', lineHeight:1.9}}>
          <div>题库：<strong style={{color:'var(--ink)'}}>{currentBank.name}</strong></div>
          <div>范围：{l1 || '全部一级'}{l2 ? ` / ${l2}` : ''}{l3 ? ` / ${l3}` : ''}</div>
          <div>当前可选题量：<strong style={{color:'var(--brand)', fontSize:22}}>{available}</strong> 题</div>
          <div>本次将抽取：<strong>{clamp(Number(customCount)||count,1,MAX_Q)}</strong> 题{available>0 ? <span className="muted">（实际 {Math.min(clamp(Number(customCount)||count,1,MAX_Q), available)} 题）</span> : null}</div>
        </div>
        <div className="divider"></div>
        <button className="btn primary" style={{width:'100%', justifyContent:'center', padding:'13px 16px'}} disabled={loading || available===0} onClick={start}>
          <Icon name="play"/>{loading ? '准备中...' : '开始练习'}
        </button>
        {available===0 && <div className="small muted" style={{marginTop:10}}>当前范围没有题目，请调整章节或先导入题库。</div>}
        <div className="notice" style={{marginTop:14}}>
          规则：单选/多选即时判分；多选需全对才得分；每题作答都会记录为 1 次题次。
        </div>
      </div>
    </div>
  </>;
}

function PracticeSession({ session, setSession, go, setNotice, bankName }) {
  const q = session.questions[session.index];
  const total = session.questions.length;
  const answeredCount = Object.keys(session.submitted).length;
  const correctCount = Object.values(session.results).filter(Boolean).length;
  const [langs, setLangs] = useState({});
  const lang = (q && langs[q.id]) || 'zh';
  const setLang = (l) => { if (!q) return; setLangs(m => ({ ...m, [q.id]: l })); };
  const showEn = lang === 'en';

  function toggleOption(key) {
    if (!q || session.submitted[q.id]) return;
    setSession(s => {
      const cur = s.answers[q.id] || [];
      let next;
      if (q.type === 'single') next = [key];
      else next = cur.includes(key) ? cur.filter(x=>x!==key) : [...cur, key].sort();
      return { ...s, answers: { ...s.answers, [q.id]: next } };
    });
  }

  function setMatchAnswer(itemIndex, value) {
    if (!q || session.submitted[q.id] || q.type !== 'matching') return;
    setSession(s => {
      const cur = Array.isArray(s.answers[q.id]) ? [...s.answers[q.id]] : [];
      cur[itemIndex] = value;
      return { ...s, answers: { ...s.answers, [q.id]: cur } };
    });
  }

  async function submit() {
    if (!q || session.submitted[q.id]) return;
    const chosen = session.answers[q.id] || [];
    if (q.type === 'matching') {
      const totalItems = (q.matchItems||[]).length;
      const filled = chosen.filter(Boolean).length;
      if (filled < totalItems) { setNotice({type:'warn', msg:'请先完成所有匹配项'}); return; }
    } else {
      if (chosen.length === 0) { setNotice({type:'warn', msg:'请先选择答案'}); return; }
    }
    let ok = false;
    let normalizedChosen = chosen;
    if (q.type === 'matching') {
      const correct = (q.matchItems||[]).map(it => it.answer);
      ok = sameOrdered(chosen, correct);
      normalizedChosen = chosen;
    } else {
      normalizedChosen = normalizeAnswer(chosen.join(''));
      ok = sameArray(normalizedChosen, q.answer || []);
    }
    const attempt = {
      bankId: session.bankId,
      questionId: q.id,
      mode: session.mode,
      sessionId: session.id,
      chosen: normalizedChosen,
      correctAnswer: q.type === 'matching' ? (q.matchItems||[]).map(it=>it.answer) : (q.answer || []),
      isCorrect: ok,
      createdAt: now()
    };
    await db.attempts.add(attempt);
    // wrong book
    const wrongKey = [session.bankId, q.id];
    const existingWrong = await db.wrongs.get(wrongKey);
    const ts = now();
    if (!ok) {
      // ignored questions stay ignored (user can unignore manually), but still record attempt stats
      if (existingWrong?.state === 'ignored') {
        await db.wrongs.put({ ...existingWrong, lastSeenAt: ts, recentResults: [false, ...(existingWrong?.recentResults || [])].slice(0, 10) });
      } else {
        const prevLevel = Number(existingWrong?.reviewLevel || 0);
        const nextLevel = Math.max(0, prevLevel - 1);
        const nextState = existingWrong ? 'reviewing' : 'new';
        await db.wrongs.put({
          bankId: session.bankId,
          questionId: q.id,
          errorCount: (existingWrong?.errorCount || 0) + 1,
          correctStreak: 0,
          lastWrongAt: ts,
          lastCorrectAt: existingWrong?.lastCorrectAt || null,
          lastSeenAt: ts,
          mastered: false,
          state: nextState,
          reviewLevel: nextLevel,
          nextReviewAt: ts, // due immediately
          reason: existingWrong?.reason || '',
          note: existingWrong?.note || '',
          recentResults: [false, ...(existingWrong?.recentResults || [])].slice(0, 10),
        });
      }
    } else if (existingWrong) {
      if (existingWrong.state === 'ignored') {
        await db.wrongs.put({ ...existingWrong, lastSeenAt: ts, lastCorrectAt: ts, recentResults: [true, ...(existingWrong?.recentResults || [])].slice(0, 10) });
      } else {
        const streak = (existingWrong.correctStreak || 0) + 1;
        const mastered = streak >= 2; // 连续答对2次才掌握
        const prevLevel = Number(existingWrong?.reviewLevel || 0);
        const nextLevel = mastered ? Math.max(prevLevel, 2) : Math.max(prevLevel, 1);
        const intervalMin = mastered ? 24*60*3 : (nextLevel >= 2 ? 24*60 : 10); // mastered:3天, level2:1天, else 10分钟
        await db.wrongs.put({
          ...existingWrong,
          correctStreak: streak,
          lastCorrectAt: ts,
          lastSeenAt: ts,
          mastered,
          state: mastered ? 'mastered' : 'reviewing',
          masteredAt: mastered ? (existingWrong.masteredAt || ts) : null,
          reviewLevel: nextLevel,
          nextReviewAt: ts + intervalMin * 60 * 1000,
          recentResults: [true, ...(existingWrong?.recentResults || [])].slice(0, 10),
        });
      }
    }
    setSession(s => {
      const ns = { ...s, submitted: { ...s.submitted, [q.id]: true }, results: { ...s.results, [q.id]: ok } };
      return ns;
    });
    // update session summary
    const done = answeredCount + 1;
    const corr = correctCount + (ok?1:0);
    await db.sessions.update(session.id, { done, correct: corr, finishedAt: done===total ? now() : null });
  }

  function jump(i) { setSession(s => ({ ...s, index: clamp(i, 0, total-1) })); }
  function next() {
    if (session.index < total - 1) jump(session.index + 1);
  }
  function prev() { if (session.index > 0) jump(session.index - 1); }

  const done = answeredCount >= total;
  if (done && session.showResult) {
    const accuracy = total ? Math.round(correctCount*1000/total)/10 : 0;
    return <div className="card panel">
      <div className="top" style={{marginBottom:10}}>
        <div><h2>本次练习完成</h2><p>{bankName} · {modeLabel(session.mode)}</p></div>
      </div>
      <div className="grid stats" style={{marginTop:10}}>
        <div className="stat"><div className="label">作答题次</div><div className="value">{total}</div></div>
        <div className="stat"><div className="label">答对题次</div><div className="value" style={{color:'var(--ok)'}}>{correctCount}</div></div>
        <div className="stat"><div className="label">答错题次</div><div className="value" style={{color:'var(--danger)'}}>{total-correctCount}</div></div>
        <div className="stat"><div className="label">正确率（按题次）</div><div className="value">{accuracy}%</div></div>
      </div>
      <div className="divider"></div>
      <div className="row">
        <button className="btn primary" onClick={()=>setSession(null)}>再来一组</button>
        <button className="btn" onClick={()=>go('/wrong')}>查看错题本</button>
        <button className="btn" onClick={()=>go('/history')}>练习记录</button>
      </div>
      <div className="section-title"><h3>答题回顾</h3><span>点击可回看</span></div>
      <div className="list">
        {session.questions.map((qq,i)=>{
          const ok = session.results[qq.id];
          const chosen = session.answers[qq.id]||[];
          return <div key={qq.id} className="q-item" style={{cursor:'pointer'}} onClick={()=>setSession(s=>({...s,index:i,showResult:false}))}>
            <div className="row" style={{justifyContent:'space-between'}}>
              <div><span className={`tag ${ok?'':'warn'}`} style={!ok?{}:{background:'var(--ok-soft)',color:'var(--ok)'}}>{ok?'正确':'错误'}</span> <span className="small muted" style={{marginLeft:8}}>第 {i+1}题 · {typeLabel(qq.type)}</span></div>
              <span className="small muted">你的答案：{chosen.join('')||'-'} / 正确：{(qq.answer||[]).join('')}</span>
            </div>
            <div style={{marginTop:8}}>{qq.stemText?.slice(0,100) || '(图片题)'}</div>
            {qq.type==='matching' && <div className="small muted" style={{marginTop:6}}>正确：{(qq.matchItems||[]).map(it=>it.answer).join('')}</div>}
          </div>;
        })}
      </div>
    </div>;
  }

  const chosen = q ? (session.answers[q.id] || []) : [];
  const submitted = q ? !!session.submitted[q.id] : false;
  const isCorrect = q ? !!session.results[q.id] : false;

  return <div className="card practice">
    <div className="practice-head">
      <div>
        <div className="row" style={{gap:8, marginBottom:6}}>
          <span className="tag">{modeLabel(session.mode)}</span>
          <span className="tag gray">{typeLabel(q.type)}</span>
          {q.level1 && <span className="tag gray">{q.level1}</span>}
          {q.level2 && <span className="tag gray">{q.level2}</span>}
          {showEn && <span className="tag">英文显示</span>}
        </div>
        <div className="small muted">{bankName} · 第 {session.index+1} / {total} 题 · 已作答 {answeredCount} 题次</div>
      </div>
      <div style={{minWidth:180, flex:1, maxWidth:320}}>
        <div className="progress"><span style={{width:`${Math.round(((session.index+1)/total)*100)}%`}}></span></div>
        <div className="small muted" style={{marginTop:6, textAlign:'right'}}>正确 {correctCount} / 已答 {answeredCount}</div>
      </div>
    </div>

    <div className="row" style={{justifyContent:'space-between', alignItems:'flex-start', gap:12}}>
      <div className="practice-stem" style={{margin:0, flex:1}}>{session.index+1}. {pickText(q.stemText || '(图片题)', q.stemTextEn, showEn)} </div>
      <LangToggle q={q} lang={lang} setLang={setLang} />
    </div>
    <QuestionImages ids={q.stemImages} />

    <div style={{margin:'8px 0 14px'}} className="small muted">
      {q.type==='multiple' ? '多选题：选择所有正确答案，全对才得分。' : q.type==='matching' ? '匹配题：为每个编号选择对应候选项，全部匹配正确才得分。' : '单选题：选择一个正确答案。'}
      {showEn && <span style={{marginLeft:8, color:'#9a6d1f'}}>英文仅用于查看，答题请切回中文。</span>}
    </div>

    {q.type === 'matching' ? <div className="list">
      {(q.matchItems||[]).map((it, i) => {
        const value = (chosen[i] || '');
        const correct = it.answer;
        const show = submitted;
        const ok = show && value === correct;
        const bad = show && value !== correct;
        return <div key={it.id||i} className={`q-item ${ok?'':bad?'':''}`} style={{padding:14}}>
          <div style={{display:'flex', gap:12, alignItems:'flex-start', justifyContent:'space-between', flexWrap:'wrap'}}>
            <div style={{flex:1, minWidth:220}}>
              <div style={{fontWeight:700, marginBottom:6}}>{it.label}. {pickText(it.text, it.textEn, showEn)}</div>
              {show && <div className={`small ${ok?'':'muted'}`} style={{color: ok ? 'var(--ok)' : 'var(--danger)'}}>
                {ok ? '匹配正确' : `正确：${correct} · ${pickText((q.options||[]).find(o=>o.key===correct)?.text||'', (q.options||[]).find(o=>o.key===correct)?.textEn||'', showEn)}`}
              </div>}
            </div>
            <div style={{minWidth:220, flex:'0 1 320px'}}>
              <select value={value} disabled={submitted || showEn} onChange={e=>setMatchAnswer(i, e.target.value)}>
                <option value="">请选择对应项...</option>
                {(q.options||[]).map(o => <option key={o.key} value={o.key}>{o.key}. {pickText(o.text, o.textEn, showEn)}</option>)}
              </select>
            </div>
          </div>
        </div>;
      })}
      <div className="notice">候选项：{(q.options||[]).map(o=>`${o.key}. ${pickText(o.text,o.textEn,showEn)}`).join(' / ')}</div>
    </div> : <div className="list">
      {(q.optionOrder || (q.options||[]).map(o=>o.key)).map((key) => {
        const opt = (q.options||[]).find(o=>o.key===key);
        if (!opt) return null;
        const selected = chosen.includes(key);
        const show = submitted;
        const correctOpt = (q.answer||[]).includes(key);
        let cls = 'answer-opt';
        if (show) {
          if (correctOpt) cls += ' correct';
          else if (selected) cls += ' wrong';
        } else if (selected) cls += ' selected';
        return <button key={key} className={cls} onClick={()=>toggleOption(key)} disabled={submitted || showEn}>
          <span className="mark">{key}</span>
          <div style={{flex:1}}>
            <div style={{whiteSpace:'pre-wrap'}}>{pickText(opt.text || '(图片选项)', opt.textEn, showEn)}</div>
            <QuestionImages ids={opt.images} />
          </div>
        </button>;
      })}
    </div>}

    {submitted && <div className={`feedback ${isCorrect?'ok':'bad'}`}>
      <h4>{isCorrect ? '回答正确' : '回答错误'}</h4>
      <div>你的答案：<strong>{q.type==='matching' ? (chosen||[]).map((v,i)=>`${q.matchItems?.[i]?.label||i+1}:${v||'-'}`).join(' ') : ((chosen||[]).join('') || '-')}</strong>　正确答案：<strong>{q.type==='matching' ? (q.matchItems||[]).map(it=>`${it.label}:${it.answer}`).join(' ') : ((q.answer||[]).join(''))}</strong></div>
      {(q.analysisText || q.analysisTextEn) ? <div style={{marginTop:10, whiteSpace:'pre-wrap'}}><span className="muted">解析：</span>{pickText(q.analysisText, q.analysisTextEn, showEn) || '(暂无解析)'}</div> : null}
    </div>}

    <div className="practice-actions">
      <div className="row">
        <button className="btn" onClick={prev} disabled={session.index===0}>上一题</button>
        {!submitted ? <button className="btn primary" onClick={submit} disabled={showEn && !submitted} title={showEn?'英文仅查看，请切回中文答题':''}>提交本题</button>
          : session.index < total-1 ? <button className="btn primary" onClick={next}>下一题</button>
          : <button className="btn primary" onClick={()=>setSession(s=>({...s, showResult:true}))}>查看本次结果</button>}
        {showEn && !submitted && <span className="small muted">英文模式下不可答题</span>}
      </div>
      <div className="row">
        <button className="btn ghost" onClick={()=>{ if(confirm('确定结束本次练习？已提交的题次会保留。')) setSession(s=>({...s, showResult:true})); }}>结束练习</button>
      </div>
    </div>
  </div>;
}

function WrongBook({ currentBank, currentBankId, go, setNotice, setPracticeLaunch }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [langs, setLangs] = useState({});
  const [qtext, setQtext] = useState('');
  const [statusFilter, setStatusFilter] = useState('active'); // active|due|reviewing|new|mastered|ignored|all
  const [typeFilter, setTypeFilter] = useState('');
  const [levelFilter, setLevelFilter] = useState('');
  const [sortBy, setSortBy] = useState('recentWrong'); // recentWrong|errorCount|due|recentSeen
  const [selected, setSelected] = useState({});
  const [detailId, setDetailId] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editNote, setEditNote] = useState('');
  const [detailAttempts, setDetailAttempts] = useState([]);
  const [recentAttempts, setRecentAttempts] = useState([]);
  const [undoStack, setUndoStack] = useState([]); // {label, records:[]}
  const [showMastered, setShowMastered] = useState(true);
  const [exportOpts, setExportOpts] = useState({ includeAnalysis:true, includeEnglish:true, includeNotes:true, onlyActive:false });
  const [page, setPage] = useState(1);
  const pageSize = 30;
  const setLang = (id, lang) => setLangs(m => ({...m, [id]: lang}));

  async function load() {
    if(!currentBankId){ setItems([]); setRecentAttempts([]); setLoading(false); return; }
    setLoading(true);
    const ws = await db.wrongs.where('bankId').equals(currentBankId).toArray();
    const qs = await db.questions.bulkGet(ws.map(w=>w.questionId));
    const merged = ws.map((w,i)=>({ ...w, question: qs[i] })).filter(x=>x.question);
    setItems(merged);
    const atts = await db.attempts.where('bankId').equals(currentBankId).reverse().sortBy('createdAt');
    setRecentAttempts(atts.slice(0, 300));
    setLoading(false);
  }
  useEffect(()=>{ load(); }, [currentBankId]);

  const nowTs = Date.now();
  const levelOptions = useMemo(()=>Array.from(new Set(items.map(i=>i.question?.level1).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'zh')), [items]);
  const reasonOptions = ['概念不清','粗心','审题错误','记忆混淆','计算/步骤错误','未掌握英文表述','题目有歧义/待核对','其他'];

  const normalized = (w) => {
    const state = w.state || (w.mastered ? 'mastered' : ((w.correctStreak||0)>0 ? 'reviewing' : 'new'));
    return { ...w, state };
  };

  const filtered = useMemo(()=>{
    let list = items.map(normalized).filter(w=>{
      if (!showMastered && w.state === 'mastered' && statusFilter !== 'mastered' && statusFilter !== 'all') return false;
      if (statusFilter==='active' && (w.state === 'mastered' || w.state === 'ignored')) return false;
      if (statusFilter==='mastered' && w.state !== 'mastered') return false;
      if (statusFilter==='ignored' && w.state !== 'ignored') return false;
      if (statusFilter==='new' && w.state !== 'new') return false;
      if (statusFilter==='reviewing' && w.state !== 'reviewing') return false;
      if (statusFilter==='due' && (w.state === 'mastered' || w.state === 'ignored' || (w.nextReviewAt && w.nextReviewAt > nowTs))) return false;
      if (typeFilter && w.question?.type !== typeFilter) return false;
      if (levelFilter && w.question?.level1 !== levelFilter) return false;
      if (qtext) {
        const hay = `${w.question?.id||''} ${w.question?.stemText||''} ${w.question?.stemTextEn||''} ${w.note||''} ${w.reason||''}`.toLowerCase();
        if (!hay.includes(qtext.toLowerCase().trim())) return false;
      }
      return true;
    });
    list.sort((a,b)=>{
      if (sortBy==='errorCount') return (b.errorCount||0)-(a.errorCount||0) || (b.lastWrongAt||0)-(a.lastWrongAt||0);
      if (sortBy==='due') return (a.nextReviewAt||9e15)-(b.nextReviewAt||9e15) || (b.errorCount||0)-(a.errorCount||0);
      if (sortBy==='recentSeen') return (b.lastSeenAt||b.lastWrongAt||0)-(a.lastSeenAt||a.lastWrongAt||0);
      return (b.lastWrongAt||0)-(a.lastWrongAt||0) || (b.errorCount||0)-(a.errorCount||0);
    });
    return list;
  }, [items, statusFilter, typeFilter, levelFilter, qtext, sortBy, nowTs, showMastered]);

  const active = items.map(normalized).filter(i=>i.state!=='mastered' && i.state!=='ignored');
  const dueCount = items.map(normalized).filter(i=>i.state!=='mastered' && i.state!=='ignored' && (!i.nextReviewAt || i.nextReviewAt <= nowTs)).length;
  const masteredCount = items.map(normalized).filter(i=>i.state==='mastered').length;
  const ignoredCount = items.map(normalized).filter(i=>i.state==='ignored').length;
  const selectedIds = filtered.filter(i=>selected[i.questionId]).map(i=>i.questionId);

  useEffect(()=>{ setPage(1); }, [statusFilter,typeFilter,levelFilter,qtext,sortBy,showMastered,currentBankId]);
  useEffect(()=>{
    // keep selection valid
    setSelected(prev=>{
      const ok = {};
      for (const it of filtered) if (prev[it.questionId]) ok[it.questionId]=true;
      return ok;
    });
  }, [statusFilter,typeFilter,levelFilter,qtext,items.length,showMastered]);

  useEffect(()=>{
    const cur = items.find(i=>i.questionId===detailId);
    setEditReason(cur?.reason || '');
    setEditNote(cur?.note || '');
    if (!cur || !currentBankId) { setDetailAttempts([]); return; }
    (async()=>{
      const list = await db.attempts.where('[bankId+questionId]').equals([currentBankId, cur.questionId]).reverse().sortBy('createdAt');
      setDetailAttempts(list.slice(0,8));
    })();
  }, [detailId, items, currentBankId]);

  function pushUndo(label, records) {
    if (!records?.length) return;
    setUndoStack(stack => [{ label, records: records.map(r=>({ ...r })), at: now() }, ...stack].slice(0, 10));
  }
  async function undoLast() {
    const last = undoStack[0];
    if (!last) return;
    await db.wrongs.bulkPut(last.records);
    setUndoStack(stack => stack.slice(1));
    await load();
    setNotice({type:'ok', msg:`已撤销：${last.label}`});
  }

  async function clearMastered() {
    if(!currentBankId) return;
    const ws = await db.wrongs.where('bankId').equals(currentBankId).filter(w=> (w.state ? w.state==='mastered' : !!w.mastered)).toArray();
    if (!ws.length) return;
    pushUndo(`清理已掌握（${ws.length}题）`, ws);
    await Promise.all(ws.map(w=>db.wrongs.delete([w.bankId,w.questionId])));
    setItems(list=>list.filter(x=>!ws.some(w=>w.questionId===x.questionId)));
    setNotice({type:'ok', msg:`已清理 ${ws.length} 条已掌握记录，可撤销`});
  }
  async function removeOne(w) {
    pushUndo(`移除错题 ${w.question?.id || w.questionId}`, [w]);
    await db.wrongs.delete([w.bankId,w.questionId]);
    setItems(list=>list.filter(x=>!(x.bankId===w.bankId&&x.questionId===w.questionId)));
  }
  async function markMastered(w, mastered=true) {
    const prev = { ...w };
    const patch = { ...w, mastered, masteredAt: mastered ? now() : null, state: mastered ? 'mastered' : 'reviewing', correctStreak: mastered ? Math.max(2, w.correctStreak||0) : 0, nextReviewAt: mastered ? (w.nextReviewAt||null) : now() };
    pushUndo(mastered ? '标记已掌握' : '标记待巩固', [prev]);
    await db.wrongs.put(patch);
    setItems(list=>list.map(x=>x.questionId===w.questionId?{...x,...patch}:x));
  }
  async function markIgnored(w, ignored=true) {
    const prev = { ...w };
    const patch = { ...w, state: ignored ? 'ignored' : 'reviewing', mastered:false, ignoredAt: ignored ? now() : null, nextReviewAt: ignored ? null : now() };
    pushUndo(ignored ? '忽略题目' : '取消忽略', [prev]);
    await db.wrongs.put(patch);
    setItems(list=>list.map(x=>x.questionId===w.questionId?{...x,...patch}:x));
  }
  async function saveNote(w) {
    const patch = { ...w, reason: editReason, note: editNote, updatedAt: now() };
    await db.wrongs.put(patch);
    setItems(list=>list.map(x=>x.questionId===w.questionId?{...x,...patch}:x));
    setNotice({type:'ok', msg:'已保存错因/备注'});
  }

  const analytics = useMemo(()=>{
    const byQ = new Map();
    for (const a of recentAttempts) {
      const arr = byQ.get(a.questionId) || [];
      arr.push(a); byQ.set(a.questionId, arr);
    }
    const topRepeated = items
      .map(w=>{
        const arr = (byQ.get(w.questionId)||[]).slice().sort((a,b)=>b.createdAt-a.createdAt);
        const wrongAttempts = arr.filter(x=>!x.isCorrect).length;
        return { ...w, wrongAttempts };
      })
      .sort((a,b)=>(b.errorCount||0)-(a.errorCount||0) || (b.wrongAttempts||0)-(a.wrongAttempts||0))
      .slice(0,5);
    const chapterMap = new Map();
    for (const w of items.filter(x=>!x.mastered)) {
      const k = w.question?.level1 || '未分章';
      chapterMap.set(k, (chapterMap.get(k)||0)+1);
    }
    const chapters = Array.from(chapterMap.entries()).sort((a,b)=>b[1]-a[1]).slice(0,6);
    const last7 = [];
    for (let i=6;i>=0;i--) {
      const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate()-i);
      const start = d.getTime(); const end = start + 86400000;
      const dayAtt = recentAttempts.filter(a=>a.createdAt>=start && a.createdAt<end);
      const wrongIds = new Set(items.map(x=>x.questionId));
      const rel = dayAtt.filter(a=>wrongIds.has(a.questionId));
      const total = rel.length;
      const correct = rel.filter(a=>a.isCorrect).length;
      last7.push({ label:`${d.getMonth()+1}/${d.getDate()}`, total, correct, rate: total?Math.round(correct*100/total):0 });
    }
    return { topRepeated, chapters, last7 };
  }, [items, recentAttempts]);
  async function batchRemove() {
    const ids = new Set(selectedIds);
    if (!ids.size) return;
    const targets = items.filter(i=>ids.has(i.questionId));
    pushUndo(`批量移除（${targets.length}题）`, targets);
    await Promise.all(targets.map(w=>db.wrongs.delete([w.bankId,w.questionId])));
    setItems(list=>list.filter(x=>!ids.has(x.questionId)));
    setSelected({});
  }
  async function batchMastered(mastered=true) {
    const ids = new Set(selectedIds);
    if (!ids.size) return;
    const targets = items.filter(i=>ids.has(i.questionId));
    pushUndo(mastered ? `批量标记已掌握（${targets.length}题）` : `批量标记待巩固（${targets.length}题）`, targets);
    await Promise.all(targets.map(w=>db.wrongs.put({ ...w, mastered, masteredAt: mastered ? now() : null, state: mastered ? 'mastered' : 'reviewing', correctStreak: mastered ? Math.max(2, w.correctStreak||0) : 0, nextReviewAt: mastered ? (w.nextReviewAt||null) : now() })));
    setItems(list=>list.map(x=>ids.has(x.questionId)?{...x, mastered, masteredAt: mastered?now():null, state: mastered?'mastered':'reviewing', correctStreak: mastered?Math.max(2,x.correctStreak||0):0, nextReviewAt: mastered ? (x.nextReviewAt||null) : now()}:x));
    setSelected({});
  }
  async function batchIgnore(ignored=true) {
    const ids = new Set(selectedIds);
    if (!ids.size) return;
    const targets = items.filter(i=>ids.has(i.questionId));
    pushUndo(ignored ? `批量忽略（${targets.length}题）` : `批量取消忽略（${targets.length}题）`, targets);
    await Promise.all(targets.map(w=>db.wrongs.put({ ...w, state: ignored ? 'ignored' : 'reviewing', mastered:false, ignoredAt: ignored ? now() : null, nextReviewAt: ignored ? null : now() })));
    setItems(list=>list.map(x=>ids.has(x.questionId)?{...x, state: ignored?'ignored':'reviewing', mastered:false, ignoredAt: ignored?now():null, nextReviewAt: ignored?null:now()}:x));
    setSelected({});
  }
  function startWrongPractice(ids=null, mode='wrong') {
    const launch = { mode, count: Math.min(MAX_Q, (ids&&ids.length) || (mode==='review'?dueCount:active.length) || 20) };
    if (ids && ids.length) launch.questionIds = ids;
    if (levelFilter) launch.l1 = levelFilter;
    setPracticeLaunch(launch);
    go('/practice');
  }

  function exportWrongBook(kind='csv') {
    const src = filtered.map(normalized).filter(w => !exportOpts.onlyActive || (w.state !== 'mastered' && w.state !== 'ignored'));
    if (!src.length) { setNotice({type:'warn', msg:'当前没有可导出的错题'}); return; }
    const rows = src.map((w, i) => {
      const q = w.question || {};
      const opts = (q.options||[]).map(o=>{
        const zh = o.text || '';
        const en = exportOpts.includeEnglish ? (o.textEn || '') : '';
        return `${o.key}. ${zh}${en?` / ${en}`:''}`;
      }).join(' | ');
      const ans = q.type==='matching' ? (q.matchItems||[]).map(it=>`${it.label}:${it.answer}`).join(' ') : (q.answer||[]).join('');
      const stemZh = q.stemText || '';
      const stemEn = exportOpts.includeEnglish ? (q.stemTextEn || '') : '';
      const analysisZh = exportOpts.includeAnalysis ? (q.analysisText || '') : '';
      const analysisEn = (exportOpts.includeAnalysis && exportOpts.includeEnglish) ? (q.analysisTextEn || '') : '';
      return {
        idx: i+1,
        questionId: q.id || '',
        state: ({new:'新错题',reviewing:'复习中',mastered:'已掌握',ignored:'已忽略'}[w.state] || w.state),
        type: typeLabel(q.type),
        level1: q.level1||'', level2: q.level2||'', level3: q.level3||'',
        stem: stemZh + (stemEn ? `\n[EN] ${stemEn}` : ''),
        options: q.type==='matching'
          ? (q.matchItems||[]).map(it=>`${it.label}. ${it.text}${exportOpts.includeEnglish&&it.textEn?` / ${it.textEn}`:''} -> ${it.answer}`).join('\n')
          : opts,
        answer: ans,
        analysis: analysisZh + (analysisEn ? `\n[EN] ${analysisEn}` : ''),
        errorCount: w.errorCount||0,
        correctStreak: w.correctStreak||0,
        reason: exportOpts.includeNotes ? (w.reason||'') : '',
        note: exportOpts.includeNotes ? (w.note||'') : '',
        lastWrongAt: fmtTime(w.lastWrongAt),
        nextReviewAt: fmtTime(w.nextReviewAt),
      };
    });

    if (kind === 'csv') {
      const headers = ['序号','题目ID','状态','题型','一级章节','二级章节','三级章节','题干','选项/匹配','正确答案','解析','错误次数','连续答对','错因','备注','最近答错','下次复习'];
      const esc = (v) => `"${String(v??'').replace(/"/g,'""')}"`;
      const lines = [headers.join(',')];
      for (const r of rows) lines.push([r.idx,r.questionId,r.state,r.type,r.level1,r.level2,r.level3,r.stem,r.options,r.answer,r.analysis,r.errorCount,r.correctStreak,r.reason,r.note,r.lastWrongAt,r.nextReviewAt].map(esc).join(','));
      const blob = new Blob(['\ufeff' + lines.join('\n')], {type:'text/csv;charset=utf-8;'});
      downloadBlob(blob, `错题本-${currentBank?.name||'题库'}-${fmtDate(now())}.csv`);
      setNotice({type:'ok', msg:`已导出 ${rows.length} 条（CSV，可用 Excel 打开）`});
      return;
    }

    // print / PDF
    const html = `<!doctype html><html><head><meta charset="utf-8"/><title>错题复习清单</title>
      <style>
        body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;padding:24px;color:#183231;line-height:1.6;}
        h1{margin:0 0 6px;font-size:24px;} .muted{color:#6a7f7c;font-size:12px;}
        .meta{margin-bottom:18px;} .q{border:1px solid #d8e6e3;border-radius:10px;padding:14px;margin:0 0 12px;break-inside:avoid;}
        .head{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px;}
        .tag{font-size:12px;padding:2px 8px;border-radius:999px;background:#eef6f4;color:#3f6663;border:1px solid #d8e6e3;}
        .tag.bad{background:#fdeceb;color:#a9443f;border-color:#f2c9c6;}
        .stem{font-weight:700;margin:6px 0;} .opts{margin:8px 0;} .opt{margin:4px 0;} .ans{margin-top:8px;}
        .box{background:#f7fbfa;border:1px solid #e3ecea;border-radius:8px;padding:8px 10px;margin-top:8px;}
        @media print{body{padding:0}}
      </style></head><body>
      <h1>错题复习清单</h1>
      <div class="meta muted">${escapeHtml(currentBank?.name||'题库')} · 导出时间 ${escapeHtml(fmtTime(now()))} · 共 ${rows.length} 题</div>
      ${rows.map(r=>`
        <div class="q">
          <div class="head">
            <span class="tag bad">${escapeHtml(r.state)}</span>
            <span class="tag">${escapeHtml(r.type)}</span>
            ${r.level1?`<span class="tag">${escapeHtml(r.level1)}</span>`:''}
            ${r.level2?`<span class="tag">${escapeHtml(r.level2)}</span>`:''}
            <span class="tag">错 ${r.errorCount} 次</span>
            <span class="tag">连对 ${r.correctStreak}</span>
          </div>
          <div class="stem">${r.idx}. ${escapeHtml(r.stem).replace(/\n/g,'<br/>')}</div>
          <div class="opts">${escapeHtml(r.options).replace(/\n/g,'<br/>').replace(/\|/g,'<br/>')}</div>
          <div class="ans"><strong>正确答案：</strong>${escapeHtml(r.answer)}</div>
          ${r.analysis?`<div class="box"><strong>解析：</strong><br/>${escapeHtml(r.analysis).replace(/\n/g,'<br/>')}</div>`:''}
          ${(r.reason||r.note)?`<div class="box"><strong>错因/备注：</strong>${escapeHtml(r.reason)} ${escapeHtml(r.note).replace(/\n/g,'<br/>')}</div>`:''}
          <div class="muted" style="margin-top:8px">最近答错：${escapeHtml(r.lastWrongAt)} · 下次复习：${escapeHtml(r.nextReviewAt)} · ID:${escapeHtml(r.questionId)}</div>
        </div>`).join('')}
      <script>window.onload=()=>{window.print();}</script>
      </body></html>`;
    const w = window.open('', '_blank');
    if (!w) { setNotice({type:'warn', msg:'浏览器拦截了弹窗，请允许后重试'}); return; }
    w.document.open();
    w.document.write(html);
    w.document.close();
    setNotice({type:'ok', msg:`已生成打印清单（${rows.length}题），可在打印对话框选择“存储为 PDF”`});
  }

  if (!currentBank) return <div className="card empty"><h4>请先选择题库</h4><p>选择题库后查看错题。</p></div>;

  const detail = items.find(i=>i.questionId===detailId) || null;

  return <>
    <div className="top">
      <div><h2>错题本</h2><p>{currentBank.name} · 待巩固 {active.length} 题 · 今日到期 {dueCount} 题 · 共记录 {items.length} 题</p></div>
      <div className="actions">
        <button className="btn" onClick={undoLast} disabled={!undoStack.length}>撤销</button>
        <button className="btn" onClick={()=>startWrongPractice(null,'review')} disabled={dueCount===0}><Icon name="play"/>今日复习</button>
        <button className="btn primary" onClick={()=>startWrongPractice(null,'wrong')} disabled={active.length===0}><Icon name="play"/>错题练习</button>
      </div>
    </div>

    <div className="grid stats" style={{marginBottom:16}}>
      <div className="card stat"><div className="label">待巩固</div><div className="value" style={{color:'var(--danger)'}}>{active.length}</div><div className="hint">未掌握错题</div></div>
      <div className="card stat"><div className="label">今日到期</div><div className="value" style={{color:'var(--warn)'}}>{dueCount}</div><div className="hint">按间隔复习到期</div></div>
      <div className="card stat"><div className="label">已掌握</div><div className="value" style={{color:'var(--ok)'}}>{masteredCount}</div><div className="hint">连续答对达标</div></div>
      <div className="card stat"><div className="label">已忽略</div><div className="value">{ignoredCount}</div><div className="hint">不再进入复习</div></div>
    </div>

    <div className="grid" style={{gridTemplateColumns:'repeat(12,1fr)', gap:16, marginBottom:16}}>
      <div className="card panel" style={{gridColumn:'span 7'}}>
        <div className="section-title" style={{marginTop:0}}><h3>错题分析</h3><span>基于本题库最近记录</span></div>
        <div className="small muted" style={{marginBottom:8}}>近7天（错题相关题次）纠错率</div>
        <div style={{display:'grid', gridTemplateColumns:'repeat(7,1fr)', gap:8, alignItems:'end', minHeight:140}}>
          {analytics.last7.map(d => (
            <div key={d.label} style={{textAlign:'center'}}>
              <div className="small muted" style={{marginBottom:6}}>{d.rate}%</div>
              <div style={{height:90, display:'flex', alignItems:'flex-end', justifyContent:'center'}}>
                <div style={{width:'70%', minWidth:18, height:`${Math.max(6, d.rate)}%`, background:'linear-gradient(180deg,#4aa39a,#1f7f78)', borderRadius:'8px 8px 2px 2px'}} title={`${d.correct}/${d.total}`}></div>
              </div>
              <div className="small muted" style={{marginTop:6}}>{d.label}</div>
              <div className="small muted">{d.correct}/{d.total}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="card panel" style={{gridColumn:'span 5'}}>
        <div className="section-title" style={{marginTop:0}}><h3>重点复习</h3><span>优先处理高频错题</span></div>
        <div className="small muted" style={{marginBottom:8}}>待巩固章节分布</div>
        <div className="list" style={{gap:8, marginBottom:12}}>
          {analytics.chapters.length ? analytics.chapters.map(([name,c])=>(
            <div key={name} className="row" style={{justifyContent:'space-between'}}>
              <span className="small" style={{minWidth:0, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap'}}>{name}</span>
              <span className="tag gray">{c} 题</span>
            </div>
          )) : <div className="small muted">暂无待巩固错题</div>}
        </div>
        <div className="small muted" style={{marginBottom:8}}>重复错题 Top</div>
        <div className="list" style={{gap:8}}>
          {analytics.topRepeated.length ? analytics.topRepeated.map(w=>(
            <div key={w.questionId} className="row" style={{justifyContent:'space-between'}}>
              <button className="btn ghost" style={{padding:0, maxWidth:'75%', justifyContent:'flex-start'}} onClick={()=>setDetailId(w.questionId)}>
                <span className="small" style={{overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap'}}>{w.question?.stemText?.slice(0,24) || w.questionId}</span>
              </button>
              <span className="tag warn">错 {w.errorCount||0}</span>
            </div>
          )) : <div className="small muted">暂无数据</div>}
        </div>
      </div>
    </div>

    <div className="card panel" style={{marginBottom:16}}>
      <div className="row" style={{justifyContent:'space-between'}}>
        <div className="row">
          <input className="" style={{minWidth:220}} placeholder="搜索题干/题目ID..." value={qtext} onChange={e=>setQtext(e.target.value)} />
          <select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
            <option value="active">待巩固（全部）</option>
            <option value="due">今日到期</option>
            <option value="new">新错题</option>
            <option value="reviewing">复习中</option>
            <option value="mastered">已掌握</option>
            <option value="ignored">已忽略</option>
            <option value="all">全部记录</option>
          </select>
          <select value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}>
            <option value="">全部题型</option>
            <option value="single">单选题</option>
            <option value="multiple">多选题</option>
            <option value="matching">匹配题</option>
          </select>
          <select value={levelFilter} onChange={e=>setLevelFilter(e.target.value)}>
            <option value="">全部一级章节</option>
            {levelOptions.map(v=><option key={v} value={v}>{v}</option>)}
          </select>
          <select value={sortBy} onChange={e=>setSortBy(e.target.value)}>
            <option value="recentWrong">最近答错</option>
            <option value="errorCount">错误次数</option>
            <option value="due">复习到期</option>
            <option value="recentSeen">最近练习</option>
          </select>
        </div>
        <div className="row">
          <button className="btn" onClick={()=>{ const all={}; filtered.forEach(i=>all[i.questionId]=true); setSelected(all); }}>全选当前</button>
          <button className="btn" onClick={()=>setSelected({})}>清空选择</button>
          <label className="small muted row" style={{gap:6}}><input type="checkbox" checked={showMastered} onChange={e=>setShowMastered(e.target.checked)} />显示已掌握</label>
        </div>
      </div>
      <div className="row" style={{marginTop:10, justifyContent:'space-between'}}>
        <div className="small muted">已选 {selectedIds.length} 题 · 当前筛选 {filtered.length} 题 {undoStack.length?`· 可撤销 ${undoStack.length} 步`:''}</div>
        <div className="row">
          <button className="btn" disabled={!selectedIds.length} onClick={()=>startWrongPractice(selectedIds,'wrong')}>练习所选</button>
          <button className="btn" disabled={!selectedIds.length} onClick={()=>batchMastered(true)}>标记已掌握</button>
          <button className="btn" disabled={!selectedIds.length} onClick={()=>batchMastered(false)}>标记待巩固</button>
          <button className="btn" disabled={!selectedIds.length} onClick={()=>batchIgnore(true)}>忽略</button>
          <button className="btn" disabled={!selectedIds.length} onClick={()=>batchIgnore(false)}>取消忽略</button>
          <button className="btn danger" disabled={!selectedIds.length} onClick={batchRemove}>移除所选</button>
          <button className="btn" onClick={clearMastered} disabled={!items.some(i=>(i.state|| (i.mastered?'mastered':'new'))==='mastered')}>清理已掌握</button>
        </div>
      </div>
      <div className="divider"></div>
      <div className="row" style={{justifyContent:'space-between', alignItems:'flex-end'}}>
        <div className="row">
          <label className="small muted row" style={{gap:6}}><input type="checkbox" checked={exportOpts.onlyActive} onChange={e=>setExportOpts(o=>({...o,onlyActive:e.target.checked}))}/>仅导出待巩固/复习中</label>
          <label className="small muted row" style={{gap:6}}><input type="checkbox" checked={exportOpts.includeAnalysis} onChange={e=>setExportOpts(o=>({...o,includeAnalysis:e.target.checked}))}/>含解析</label>
          <label className="small muted row" style={{gap:6}}><input type="checkbox" checked={exportOpts.includeEnglish} onChange={e=>setExportOpts(o=>({...o,includeEnglish:e.target.checked}))}/>含英文</label>
          <label className="small muted row" style={{gap:6}}><input type="checkbox" checked={exportOpts.includeNotes} onChange={e=>setExportOpts(o=>({...o,includeNotes:e.target.checked}))}/>含错因/备注</label>
        </div>
        <div className="row">
          <button className="btn" onClick={()=>exportWrongBook('csv')} disabled={!filtered.length}>导出 Excel(CSV)</button>
          <button className="btn" onClick={()=>exportWrongBook('print')} disabled={!filtered.length}>导出/打印清单(PDF)</button>
        </div>
      </div>
    </div>

    {loading ? <div className="card empty">加载中...</div> :
    items.length===0 ? <div className="card empty"><h4>暂无错题</h4><p>练习中答错的题会自动收录在这里。</p></div> :
    filtered.length===0 ? <div className="card empty"><h4>当前筛选下无结果</h4><p>调整筛选条件或切换到“全部记录”。</p></div> :
    <div className="list">
      {(() => {
        const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
        const p = clamp(page, 1, totalPages);
        const pageItems = filtered.slice((p-1)*pageSize, p*pageSize);
        return <>
      {pageItems.map((w, idx) => {
        const q = w.question;
        const lang = langs[q.id] || 'zh';
        const showEn = lang === 'en';
        const due = !w.mastered && w.state!=='ignored' && (!w.nextReviewAt || w.nextReviewAt <= nowTs);
        const stateLabel = ({new:'新错题',reviewing:'复习中',mastered:'已掌握',ignored:'已忽略'}[w.state] || (w.mastered?'已掌握':'待巩固'));
        const stateWarn = w.state!=='mastered';
        return <div className="q-item" key={`${w.bankId}_${w.questionId}`}>
          <div className="q-head">
            <div style={{display:'flex', gap:10, alignItems:'flex-start', flex:1}}>
              <input type="checkbox" checked={!!selected[w.questionId]} onChange={e=>setSelected(m=>({...m,[w.questionId]:e.target.checked}))} style={{marginTop:6}} />
              <div style={{flex:1}}>
                <div className="q-meta" style={{marginBottom:8}}>
                  <span className={`tag ${stateWarn?'warn':''}`} style={!stateWarn?{background:'var(--ok-soft)',color:'var(--ok)'}:{}}>{stateLabel}</span>
                  {due && <span className="tag warn">今日到期</span>}
                  <span className="tag gray">错 {w.errorCount||0} 次</span>
                  <span className="tag gray">连对 {w.correctStreak||0}</span>
                  <span className="tag gray">{typeLabel(q.type)}</span>
                  {q.level1 && <span className="tag gray">{q.level1}</span>}
                  {q.level2 && <span className="tag gray">{q.level2}</span>}
                  {w.reason && <span className="tag gray">{w.reason}</span>}
                  {showEn && <span className="tag">英文显示</span>}
                </div>
                <div className="q-title">{(p-1)*pageSize + idx+1}. {pickText(q.stemText || '(图片题)', q.stemTextEn, showEn)}</div>
                <QuestionImages ids={q.stemImages} />
              </div>
            </div>
            <div className="row">
              <LangToggle q={q} lang={lang} setLang={(l)=>setLang(q.id,l)} compact />
              <button className="btn" onClick={()=>setDetailId(detailId===q.id?'':q.id)}>{detailId===q.id?'收起':'详情/笔记'}</button>
            </div>
          </div>

          {q.type==='matching' ? <div className="q-opts">
            {(q.matchItems||[]).map((it,i)=>(<div key={it.id||i} className="opt correct"><span className="k">{it.label}.</span><div style={{flex:1}}><div>{pickText(it.text,it.textEn,showEn)}</div><div className="small muted" style={{marginTop:6}}>正确：{it.answer} · {pickText((q.options||[]).find(o=>o.key===it.answer)?.text||'', (q.options||[]).find(o=>o.key===it.answer)?.textEn||'', showEn)}</div></div></div>))}
            <div className="small muted">候选项：{(q.options||[]).map(o=>`${o.key}. ${pickText(o.text,o.textEn,showEn)}`).join(' / ')}</div>
          </div> : <div className="q-opts">
            {(q.options||[]).map(o => <div key={o.key} className={`opt ${(q.answer||[]).includes(o.key)?'correct':''}`}>
              <span className="k">{o.key}.</span><div style={{flex:1}}><div>{pickText(o.text,o.textEn,showEn)}</div><QuestionImages ids={o.images} /></div>
            </div>)}
          </div>}

          {(q.analysisText || q.analysisTextEn) && <div className="feedback" style={{marginTop:12}}><h4>解析</h4><div style={{whiteSpace:'pre-wrap'}}>{pickText(q.analysisText,q.analysisTextEn,showEn) || '(暂无解析)'}</div></div>}

          <div className="row" style={{marginTop:12, justifyContent:'space-between'}}>
            <span className="small muted">
              最近答错：{fmtTime(w.lastWrongAt)} {w.lastCorrectAt?`· 最近答对：${fmtTime(w.lastCorrectAt)}`:''} {w.nextReviewAt?`· 下次复习：${fmtTime(w.nextReviewAt)}`:''}
            </span>
            <div className="row">
              <button className="btn" onClick={()=>startWrongPractice([w.questionId], 'wrong')}>重做本题</button>
              <button className="btn" onClick={()=>markMastered(w, !(w.state==='mastered'))}>{w.state==='mastered'?'标为待巩固':'标为已掌握'}</button>
              <button className="btn" onClick={()=>markIgnored(w, !(w.state==='ignored'))}>{w.state==='ignored'?'取消忽略':'忽略此题'}</button>
              <button className="btn danger" onClick={()=>removeOne(w)}>移除</button>
            </div>
          </div>

          {detailId===q.id && <div className="card panel" style={{marginTop:12, background:'#fbfefd'}}>
            <div className="section-title" style={{marginTop:0}}><h3>错因与笔记</h3><span>ID: {q.id}</span></div>
            <div className="form-grid">
              <div className="field">
                <label>错因标签</label>
                <select value={editReason} onChange={e=>setEditReason(e.target.value)}>
                  <option value="">未选择</option>
                  {reasonOptions.map(r=><option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <div className="field">
                <label>最近作答结果（近10次）</label>
                <div className="row" style={{minHeight:42}}>
                  {(w.recentResults||[]).length ? (w.recentResults||[]).map((ok,i)=><span key={i} className={`tag ${ok?'':'warn'}`} style={ok?{background:'var(--ok-soft)',color:'var(--ok)'}:{}}>{ok?'对':'错'}</span>) : <span className="small muted">暂无记录</span>}
                </div>
              </div>
            </div>
            <div className="field" style={{marginTop:10}}>
              <label>备注（可记录易错点/正确思路）</label>
              <textarea rows={3} value={editNote} onChange={e=>setEditNote(e.target.value)} placeholder="例如：混淆了 A/B 的定义；英文题干中 keyword 是..." />
            </div>
            <div className="row" style={{marginTop:10, justifyContent:'space-between'}}>
              <span className="small muted">连续答对 {w.correctStreak||0} 次后自动标记已掌握（当前规则：2 次）</span>
              <button className="btn primary" onClick={()=>saveNote(w)}>保存备注</button>
            </div>
            <div className="divider"></div>
            <div className="small muted" style={{marginBottom:8}}>最近作答记录（本题）</div>
            <div className="list" style={{gap:8}}>
              {detailAttempts.length ? detailAttempts.map(a => (
                <div key={a.id} className="row" style={{justifyContent:'space-between', padding:'8px 0', borderBottom:'1px solid var(--line)'}}>
                  <span className={`tag ${a.isCorrect?'':'warn'}`} style={a.isCorrect?{background:'var(--ok-soft)',color:'var(--ok)'}:{}}>{a.isCorrect?'正确':'错误'}</span>
                  <span className="small muted" style={{flex:1, marginLeft:10}}>你的答案：{(a.chosen||[]).join('') || '-'} / 正确：{(a.correctAnswer||[]).join('')}</span>
                  <span className="small muted">{fmtTime(a.createdAt)}</span>
                </div>
              )) : <div className="small muted">暂无作答记录</div>}
            </div>
          </div>}
        </div>;
      })}
      <div className="row" style={{justifyContent:'space-between', marginTop:8}}>
        <span className="small muted">第 {p} / {totalPages} 页 · 每页 {pageSize} 题</span>
        <div className="row">
          <button className="btn" disabled={p<=1} onClick={()=>setPage(n=>Math.max(1,n-1))}>上一页</button>
          <button className="btn" disabled={p>=totalPages} onClick={()=>setPage(n=>Math.min(totalPages,n+1))}>下一页</button>
        </div>
      </div>
      </>;
      })()}
    </div>}
  </>;
}
function HistoryPage({ currentBank, currentBankId }) {
  const [stats, setStats] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [recent, setRecent] = useState([]);
  useEffect(()=>{ (async()=>{
    if(!currentBankId){ setStats(null); setSessions([]); setRecent([]); return; }
    setStats(await getBankStats(currentBankId));
    const ss = await db.sessions.where('bankId').equals(currentBankId).reverse().sortBy('createdAt');
    setSessions(ss.slice(0,50));
    const atts = await db.attempts.where('bankId').equals(currentBankId).reverse().sortBy('createdAt');
    setRecent(atts.slice(0,100));
  })(); }, [currentBankId]);

  if (!currentBank) return <div className="card empty"><h4>请先选择题库</h4></div>;
  const today = new Date(); today.setHours(0,0,0,0);
  const todayCount = recent.filter(a=>a.createdAt >= today.getTime()).length;
  const todayCorrect = recent.filter(a=>a.createdAt >= today.getTime() && a.isCorrect).length;

  return <>
    <div className="top">
      <div><h2>练习记录</h2><p>{currentBank.name} · 按题次统计正确率</p></div>
    </div>

    <div className="grid stats">
      <div className="card stat"><div className="label">累计作答题次</div><div className="value">{stats?.attempts ?? 0}</div><div className="hint">正确 {stats?.correct ?? 0} 次</div></div>
      <div className="card stat"><div className="label">累计正确率</div><div className="value">{stats?.accuracy ?? 0}%</div><div className="hint">按题次</div></div>
      <div className="card stat"><div className="label">今日作答题次</div><div className="value">{todayCount}</div><div className="hint">今日正确 {todayCorrect}</div></div>
      <div className="card stat"><div className="label">待巩固错题</div><div className="value">{stats?.wrong ?? 0}</div><div className="hint">待复习（不含已忽略）</div></div>
    </div>

    <div className="card panel" style={{marginBottom:18}}>
      <div className="section-title" style={{marginTop:0}}><h3>最近练习场次</h3><span>{sessions.length} 条</span></div>
      {sessions.length===0 ? <div className="muted small">还没有练习记录。</div> :
      <table className="table">
        <thead><tr><th>时间</th><th>模式</th><th>题量</th><th>已答</th><th>正确</th><th>正确率</th></tr></thead>
        <tbody>
          {sessions.map(s => {
            const acc = s.done ? Math.round((s.correct||0)*1000/s.done)/10 : 0;
            return <tr key={s.id}>
              <td>{fmtTime(s.createdAt)}</td>
              <td>{modeLabel(s.mode)}</td>
              <td>{s.total}</td>
              <td>{s.done||0}</td>
              <td>{s.correct||0}</td>
              <td>{acc}%</td>
            </tr>;
          })}
        </tbody>
      </table>}
    </div>

    <div className="card panel">
      <div className="section-title" style={{marginTop:0}}><h3>最近作答明细</h3><span>最近 100 题次</span></div>
      {recent.length===0 ? <div className="muted small">暂无明细。</div> :
      <table className="table">
        <thead><tr><th>时间</th><th>结果</th><th>模式</th><th>题目ID</th></tr></thead>
        <tbody>
          {recent.map((a,i)=><tr key={a.id || i}>
            <td>{fmtTime(a.createdAt)}</td>
            <td style={{color:a.isCorrect?'var(--ok)':'var(--danger)', fontWeight:700}}>{a.isCorrect?'正确':'错误'}</td>
            <td>{modeLabel(a.mode)}</td>
            <td className="muted">{a.questionId}</td>
          </tr>)}
        </tbody>
      </table>}
    </div>
  </>;
}

function Settings({ currentBank, currentBankId, banks, refresh, setNotice, go }) {
  const fileRef = useRef();
  const [busy, setBusy] = useState('');

  async function exportBackup() {
    setBusy('正在导出备份...');
    try {
      const payload = {
        version: 1,
        app: 'tixu',
        exportedAt: new Date().toISOString(),
        banks: await db.banks.toArray(),
        questions: await db.questions.toArray(),
        wrongs: await db.wrongs.toArray(),
        sessions: await db.sessions.toArray(),
        attempts: await db.attempts.toArray(),
        settings: await db.settings.toArray(),
        images: []
      };
      const images = await db.images.toArray();
      for (const img of images) {
        const buf = await img.blob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        const chunk = 0x8000;
        for (let i=0;i<bytes.length;i+=chunk) bin += String.fromCharCode(...bytes.subarray(i,i+chunk));
        payload.images.push({ id: img.id, bankId: img.bankId, hash: img.hash, mimeType: img.mimeType, ext: img.ext, size: img.size, dataBase64: btoa(bin) });
      }
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      downloadBlob(blob, `题序备份-${new Date().toISOString().slice(0,10)}.json`);
      await setSetting('lastBackupAt', now());
      setNotice({msg:`备份已导出：${payload.banks.length} 个题库，${payload.questions.length} 题，${payload.attempts.length} 条作答记录。`});
      refresh();
    } catch (e) {
      console.error(e); setNotice({type:'danger', msg:'导出失败：'+(e.message||e)});
    } finally { setBusy(''); }
  }

  async function importBackup(e) {
    const file = e.target.files?.[0]; e.target.value='';
    if (!file) return;
    if (!confirm('导入备份将与本地现有数据合并（同ID覆盖）。建议先导出当前备份。继续吗？')) return;
    setBusy('正在导入备份...');
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data || data.app !== 'tixu' || !Array.isArray(data.banks)) throw new Error('备份文件格式不正确');
      const images = (data.images||[]).map(img => {
        const bin = atob(img.dataBase64||'');
        const bytes = new Uint8Array(bin.length);
        for (let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
        return { id:img.id, bankId:img.bankId, hash:img.hash, mimeType:img.mimeType, ext:img.ext, size:img.size, blob:new Blob([bytes], {type:img.mimeType||'image/png'}) };
      });
      await db.transaction('rw', db.banks, db.questions, db.images, db.wrongs, db.sessions, db.attempts, db.settings, async ()=>{
        if (data.banks?.length) await db.banks.bulkPut(data.banks);
        if (data.questions?.length) await db.questions.bulkPut(data.questions);
        if (images.length) await db.images.bulkPut(images);
        if (data.wrongs?.length) await db.wrongs.bulkPut(data.wrongs);
        if (data.sessions?.length) await db.sessions.bulkPut(data.sessions);
        if (data.attempts?.length) await db.attempts.bulkPut(data.attempts);
        if (data.settings?.length) await db.settings.bulkPut(data.settings.filter(s=>s.key!=='currentBankId' || !currentBankId));
      });
      setNotice({msg:`备份导入完成：${(data.banks||[]).length} 个题库，${(data.questions||[]).length} 题。`});
      refresh();
    } catch (err) {
      console.error(err); setNotice({type:'danger', msg:'导入失败：'+(err.message||err)});
    } finally { setBusy(''); }
  }

  async function clearAll() {
    if (!confirm('确定清空本机所有题库、记录和错题？此操作不可恢复。')) return;
    if (!confirm('再次确认：真的要清空全部本地数据吗？')) return;
    await db.transaction('rw', db.banks, db.questions, db.images, db.wrongs, db.sessions, db.attempts, db.settings, async ()=>{
      await Promise.all([db.banks.clear(),db.questions.clear(),db.images.clear(),db.wrongs.clear(),db.sessions.clear(),db.attempts.clear(),db.settings.clear()]);
    });
    refresh(); setNotice({msg:'本地数据已清空'});
  }

  const [lastBackupAt, setLastBackupAt] = useState(null);
  useEffect(()=>{ getSetting('lastBackupAt', null).then(setLastBackupAt); }, [busy]);

  return <>
    <div className="top">
      <div><h2>备份与设置</h2><p>数据保存在本机浏览器（IndexedDB）。建议定期导出备份。</p></div>
    </div>

    <div className="card panel" style={{marginBottom:16}}>
      <div className="section-title" style={{marginTop:0}}><h3>数据备份</h3><span>{lastBackupAt ? `上次导出：${fmtTime(lastBackupAt)}` : '尚未导出备份'}</span></div>
      <p className="muted small" style={{marginTop:0}}>导出内容包括：题库、题目、图片、作答记录、错题本、练习场次。可用于换设备手动迁移。</p>
      <div className="row" style={{marginTop:14}}>
        <button className="btn primary" onClick={exportBackup} disabled={!!busy}><Icon name="dl"/>{busy||'导出备份（JSON）'}</button>
        <input ref={fileRef} type="file" accept=".json" style={{display:'none'}} onChange={importBackup} />
        <button className="btn" onClick={()=>fileRef.current?.click()} disabled={!!busy}><Icon name="upload"/>导入备份</button>
      </div>
      <div className="notice warn" style={{marginTop:14}}>iPhone/iPad 上 Safari/PWA 的本地数据在长期不用或空间紧张时可能被系统清理。重要题库请定期导出备份。</div>
    </div>

    <div className="card panel" style={{marginBottom:16}}>
      <div className="section-title" style={{marginTop:0}}><h3>模板</h3></div>
      <p className="muted small" style={{marginTop:0}}>后继题库建议按 v3 模板整理（支持题干/选项/解析英文列）；也可直接导入 2668 同款 xlsx。</p>
      <button className="btn" onClick={async()=>{ const blob = await buildTemplateWorkbook(); downloadBlob(blob,'题序-题库导入模板-v3-含英文.xlsx'); }}><Icon name="dl"/>下载导入模板 v3（含英文）</button>
    </div>

    <div className="card panel" style={{marginBottom:16}}>
      <div className="section-title" style={{marginTop:0}}><h3>使用说明（MVP）</h3></div>
      <div className="small" style={{lineHeight:1.9, color:'#56706c'}}>
        <div>1. 在“题库管理”导入 `2668.xlsx` 或模板题库（支持题干/选项图片）。</div>
        <div>2. 在“开始练习”选择模式、一级/二级/三级章节和题量（可手输，最大 200）。</div>
        <div>3. 作答后即时判分；多选题全对才得分；每题作答按 1 题次记录。</div>
        <div>4. 错题自动进入“错题本”，可筛选后进行错题练习。</div>
        <div>5. 题库更新/勘误：在 Excel 中保留“题目ID”，在题库管理选择“按题目ID合并更新”重新导入。</div>
        <div>6. 本版本仅代码托管（GitHub）；离线使用建议部署 HTTPS 后在 iPad/iPhone Safari 中“添加到主屏幕”。</div>
      </div>
    </div>

    <div className="card panel">
      <div className="section-title" style={{marginTop:0}}><h3>危险操作</h3></div>
      <p className="muted small" style={{marginTop:0}}>清空后本机所有题库、图片、记录、错题都会删除。</p>
      <button className="btn danger" onClick={clearAll}><Icon name="trash"/>清空本地全部数据</button>
    </div>
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
