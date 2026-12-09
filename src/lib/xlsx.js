import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { uid } from './db.js';
import { normalizeAnswer } from './utils.js';

const HEADER_ALIASES = {
  id: ['题目id', '题目ID', 'id', 'ID', '编号'],
  type: ['题型', '题目类型'],
  stem: ['题目', '题干', '题目（中文）', '题干（中文）', '中文题目', '中文题干'],
  stemEn: ['题目（英文）', '题目英文', '英文题目', '题干（英文）', '题干英文', '英文题干', 'stem(english)', 'stem_en', 'english stem'],
  optionA: ['答案a', '选项a', 'a'],
  optionB: ['答案b', '选项b', 'b'],
  optionC: ['答案c', '选项c', 'c'],
  optionD: ['答案d', '选项d', 'd'],
  optionE: ['答案e', '选项e', 'e'],
  optionF: ['答案f', '选项f', 'f'],
  optionG: ['答案g', '选项g', 'g'],
  optionH: ['答案h', '选项h', 'h'],
  optionAEn: ['选项a（英文）','选项a(英文)','选项a英文','答案a（英文）','答案a(英文)','答案a英文','a英文','a(英文)'],
  optionBEn: ['选项b（英文）','选项b(英文)','选项b英文','答案b（英文）','答案b(英文)','答案b英文','b英文','b(英文)'],
  optionCEn: ['选项c（英文）','选项c(英文)','选项c英文','答案c（英文）','答案c(英文)','答案c英文','c英文','c(英文)'],
  optionDEn: ['选项d（英文）','选项d(英文)','选项d英文','答案d（英文）','答案d(英文)','答案d英文','d英文','d(英文)'],
  optionEEn: ['选项e（英文）','选项e(英文)','选项e英文','答案e（英文）','答案e(英文)','答案e英文','e英文','e(英文)'],
  optionFEn: ['选项f（英文）','选项f(英文)','选项f英文','答案f（英文）','答案f(英文)','答案f英文','f英文','f(英文)'],
  optionGEn: ['选项g（英文）','选项g(英文)','选项g英文','答案g（英文）','答案g(英文)','答案g英文','g英文','g(英文)'],
  optionHEn: ['选项h（英文）','选项h(英文)','选项h英文','答案h（英文）','答案h(英文)','答案h英文','h英文','h(英文)'],
  answer: ['正确答案', '答案'],
  score: ['得分', '分值'],
  analysis: ['解析', '答案解析', '解析（中文）', '中文解析'],
  analysisEn: ['解析（英文）', '解析英文', '英文解析', 'analysis_en', 'english analysis'],
  level1: ['一级章节', '一级分类', '章节'],
  level2: ['二级章节', '二级分类'],
  level3: ['三级章节', '三级分类'],
  tags: ['标签', '知识点'],
  difficulty: ['难易程度', '难度'],
  status: ['状态', '是否启用']
};

const TYPE_MAP = {
  '单选': 'single', '单选题': 'single', 'single': 'single',
  '多选': 'multiple', '多选题': 'multiple', 'multiple': 'multiple',
  '判断': 'judge', '判断题': 'judge',
  '填空': 'fill', '填空题': 'fill',
  '简答': 'essay', '简答题': 'essay',
  '不定项': 'indefinite', '不定项选择': 'indefinite', '不定项选择题': 'indefinite',
  '匹配': 'matching', '匹配题': 'matching', 'matching': 'matching'
};

function norm(v) { return String(v ?? '').replace(/\s+/g, ' ').trim(); }
function normKey(v) { return norm(v).toLowerCase(); }
function stableId(prefix, ...parts) {
  const s = parts.join('|');
  let h = 2166136261;
  for (let i=0;i<s.length;i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${prefix}_${(h>>>0).toString(36)}_${Math.abs(s.length).toString(36)}`;
}

function mapHeaders(rowValues) {
  const map = {};
  rowValues.forEach((v, idx) => {
    const key = normKey(v);
    if (!key) return;
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.map(a => a.toLowerCase()).includes(key)) { map[field] = idx; }
    }
  });
  return map;
}

function colToNum(col) {
  let n = 0;
  for (let i = 0; i < col.length; i++) n = n * 26 + (col.charCodeAt(i) - 64);
  return n;
}

async function bufferHash(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function getByLocalName(parent, name) {
  if (!parent) return null;
  const all = parent.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) if (all[i].localName === name) return all[i];
  return null;
}
function getAllByLocalName(parent, name) {
  const out = [];
  if (!parent) return out;
  const all = parent.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) if (all[i].localName === name) out.push(all[i]);
  return out;
}
function directChildrenByLocalName(parent, name) {
  const out = [];
  if (!parent) return out;
  for (let i = 0; i < parent.childNodes.length; i++) {
    const n = parent.childNodes[i];
    if (n.nodeType === 1 && n.localName === name) out.push(n);
  }
  return out;
}

async function parseSharedStrings(zip) {
  const f = zip.file('xl/sharedStrings.xml');
  if (!f) return [];
  const xml = await f.async('string');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const sis = getAllByLocalName(doc, 'si');
  return sis.map(si => {
    // collect all <t> text (rich text)
    const ts = getAllByLocalName(si, 't');
    return ts.map(t => t.textContent || '').join('');
  });
}

function parseCellRef(ref) {
  const m = String(ref || '').match(/^([A-Z]+)(\d+)$/i);
  if (!m) return null;
  return { col: colToNum(m[1].toUpperCase()), row: Number(m[2]) };
}

async function parseSheetRows(zip, sheetPath, sharedStrings) {
  const f = zip.file(sheetPath);
  if (!f) throw new Error('未找到工作表数据');
  const xml = await f.async('string');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const sheetData = getByLocalName(doc, 'sheetData');
  const rowEls = directChildrenByLocalName(sheetData, 'row');
  const rows = new Map(); // rowNum -> {colNum: value}
  let maxRow = 0; let maxCol = 0;
  for (const rowEl of rowEls) {
    const rowNum = Number(rowEl.getAttribute('r') || 0);
    if (!rowNum) continue;
    if (rowNum > maxRow) maxRow = rowNum;
    const cells = new Map();
    const cellEls = directChildrenByLocalName(rowEl, 'c');
    for (const c of cellEls) {
      const ref = parseCellRef(c.getAttribute('r'));
      if (!ref) continue;
      const t = c.getAttribute('t'); // s, str, inlineStr, b, e
      let value = '';
      if (t === 'inlineStr') {
        const is = getByLocalName(c, 'is');
        const ts = getAllByLocalName(is, 't');
        value = ts.map(n=>n.textContent||'').join('');
      } else {
        const vEl = getByLocalName(c, 'v');
        const v = vEl ? (vEl.textContent || '') : '';
        if (t === 's') value = sharedStrings[Number(v)] ?? '';
        else if (t === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
        else value = v;
      }
      if (ref.col > maxCol) maxCol = ref.col;
      cells.set(ref.col, value);
    }
    rows.set(rowNum, cells);
  }
  return { rows, maxRow, maxCol };
}

async function parseSheetImages(zip, sheetPath, bankId) {
  // find drawing rel from sheet rels
  const sheetName = sheetPath.split('/').pop(); // sheet1.xml
  const relsPath = `xl/worksheets/_rels/${sheetName}.rels`;
  const relsFile = zip.file(relsPath);
  if (!relsFile) return { imagesByCell: new Map(), imageAssets: [] };
  const relsXml = await relsFile.async('string');
  const relsDoc = new DOMParser().parseFromString(relsXml, 'application/xml');
  const relEls = getAllByLocalName(relsDoc, 'Relationship');
  const rels = {};
  let drawingTarget = null;
  for (const rel of relEls) {
    const id = rel.getAttribute('Id');
    const type = rel.getAttribute('Type') || '';
    const target = rel.getAttribute('Target') || '';
    rels[id] = target;
    if (type.includes('/drawing')) drawingTarget = target;
  }
  if (!drawingTarget) return { imagesByCell: new Map(), imageAssets: [] };

  // normalize drawing path
  let drawingPath = drawingTarget;
  if (drawingPath.startsWith('../')) drawingPath = 'xl/' + drawingPath.slice(3);
  else if (drawingPath.startsWith('/')) drawingPath = drawingPath.slice(1);
  else if (!drawingPath.startsWith('xl/')) drawingPath = 'xl/worksheets/' + drawingPath;

  const drawingFile = zip.file(drawingPath);
  if (!drawingFile) return { imagesByCell: new Map(), imageAssets: [] };
  const drawingXml = await drawingFile.async('string');
  const drawingDoc = new DOMParser().parseFromString(drawingXml, 'application/xml');

  // drawing rels
  const drawingName = drawingPath.split('/').pop();
  const drawingRelsPath = `xl/drawings/_rels/${drawingName}.rels`;
  const drawingRelsFile = zip.file(drawingRelsPath);
  const drawingRels = {};
  if (drawingRelsFile) {
    const drXml = await drawingRelsFile.async('string');
    const drDoc = new DOMParser().parseFromString(drXml, 'application/xml');
    for (const rel of getAllByLocalName(drDoc, 'Relationship')) {
      drawingRels[rel.getAttribute('Id')] = rel.getAttribute('Target') || '';
    }
  }

  const imagesByCell = new Map();
  const imageAssets = [];
  const imageIdByHash = new Map();

  // anchors: xdr:oneCellAnchor / xdr:twoCellAnchor
  const anchors = [...getAllByLocalName(drawingDoc, 'oneCellAnchor'), ...getAllByLocalName(drawingDoc, 'twoCellAnchor')];
  for (const anchor of anchors) {
    const from = getByLocalName(anchor, 'from');
    if (!from) continue;
    const rowEl = getByLocalName(from, 'row');
    const colEl = getByLocalName(from, 'col');
    if (!rowEl || !colEl) continue;
    const row0 = Number(rowEl.textContent || 0);
    const col0 = Number(colEl.textContent || 0);

    // find blip embed r:embed
    const blip = getByLocalName(anchor, 'blip');
    const embed = blip?.getAttribute('r:embed') || blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
    if (!embed) continue;
    let target = drawingRels[embed];
    if (!target) continue;
    if (target.startsWith('../')) target = 'xl/' + target.slice(3);
    else if (!target.startsWith('xl/')) target = 'xl/drawings/' + target;

    const mediaFile = zip.file(target);
    if (!mediaFile) continue;
    const bytes = await mediaFile.async('uint8array');
    const hash = await bufferHash(bytes);
    let assetId = imageIdByHash.get(hash);
    if (!assetId) {
      assetId = uid('img');
      imageIdByHash.set(hash, assetId);
      const ext = (target.split('.').pop() || 'png').toLowerCase();
      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/png';
      imageAssets.push({ id: assetId, bankId, hash, mimeType: mime, ext, blob: new Blob([bytes], { type: mime }), size: bytes.byteLength });
    }
    const key = `${row0 + 1}:${col0 + 1}`;
    const arr = imagesByCell.get(key) || [];
    if (!arr.includes(assetId)) arr.push(assetId);
    imagesByCell.set(key, arr);
  }

  return { imagesByCell, imageAssets };
}

export async function parseWorkbook(arrayBuffer, { bankId }) {
  const zip = await JSZip.loadAsync(arrayBuffer);
  const sharedStrings = await parseSharedStrings(zip);

  // find first worksheet
  const wbFile = zip.file('xl/workbook.xml');
  let sheetPath = 'xl/worksheets/sheet1.xml';
  let sheetName = 'Sheet1';
  if (wbFile) {
    const wbXml = await wbFile.async('string');
    const wbDoc = new DOMParser().parseFromString(wbXml, 'application/xml');
    const sheets = getAllByLocalName(wbDoc, 'sheet');
    if (sheets[0]) {
      sheetName = sheets[0].getAttribute('name') || sheetName;
      // resolve via rels
      const wbRelsFile = zip.file('xl/_rels/workbook.xml.rels');
      if (wbRelsFile) {
        const relsXml = await wbRelsFile.async('string');
        const relsDoc = new DOMParser().parseFromString(relsXml, 'application/xml');
        const rels = {};
        for (const rel of getAllByLocalName(relsDoc, 'Relationship')) rels[rel.getAttribute('Id')] = rel.getAttribute('Target');
        const rid = sheets[0].getAttribute('r:id') || sheets[0].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
        if (rid && rels[rid]) {
          const t = rels[rid];
          sheetPath = t.startsWith('/') ? t.slice(1) : (t.startsWith('xl/') ? t : 'xl/' + t);
        }
      }
    }
  }

  const { rows, maxRow } = await parseSheetRows(zip, sheetPath, sharedStrings);
  const { imagesByCell, imageAssets } = await parseSheetImages(zip, sheetPath, bankId);

  // header detection
  let headerRow = -1; let map = {};
  for (let r = 1; r <= Math.min(10, maxRow); r++) {
    const row = rows.get(r);
    if (!row) continue;
    const values = [];
    for (const [col, val] of row.entries()) values[col] = val;
    const m = mapHeaders(values);
    if (m.type != null && m.stem != null && m.answer != null) { headerRow = r; map = m; break; }
  }
  if (headerRow === -1) throw new Error('未识别到模板表头，请确认包含“题型/题目/正确答案”等列');

  const get = (r, field) => {
    const col = map[field];
    if (!col) return { text: '', images: [] };
    const row = rows.get(r);
    const text = row ? (row.get(col) ?? '') : '';
    return { text: String(text ?? ''), images: imagesByCell.get(`${r}:${col}`) || [] };
  };

  const questions = [];
  const errors = [];
  const warnings = [];
  let skipped = 0;

  function tryConvertMatching(q, rawAnswerText) {
    if (q.options.length) return null;
    const stem = q.stemText || '';
    const pattern = /(?<![A-Za-z0-9])(?<label>\d+|[A-Z])[.．、]\s*(?<text>[^\n\[\]]+?)\s*\[\s*\]/g;
    const items = [...stem.matchAll(pattern)];
    if (items.length < 2) return null;
    const labels = items.map(m => m.groups.label);
    const expectNum = items.map((_, i) => String(i + 1));
    const expectLetter = items.map((_, i) => String.fromCharCode(65 + i));
    if (!(JSON.stringify(labels) === JSON.stringify(expectNum) || JSON.stringify(labels) === JSON.stringify(expectLetter))) return null;
    const tail = stem.slice(items[items.length - 1].index + items[items.length - 1][0].length);
    const markerRe = /(?<![A-Za-z0-9])([A-Z])[.．、:：\s]\s*/g;
    const markers = [...tail.matchAll(markerRe)];
    if (markers.length < 2) return null;
    const optionLabels = markers.map(m => m[1]);
    if (new Set(optionLabels).size !== optionLabels.length) return null;
    const rawAnswers = String(rawAnswerText || '').trim().toUpperCase().split(/[;；,，、\s]+/).filter(Boolean);
    if (rawAnswers.length !== items.length || rawAnswers.some(a => !optionLabels.includes(a))) return null;
    const options = [];
    for (let i = 0; i < markers.length; i++) {
      const text = tail.slice(markers[i].index + markers[i][0].length, i + 1 < markers.length ? markers[i + 1].index : tail.length).trim();
      if (!text) return null;
      options.push({ key: markers[i][1], text, textEn: '', images: [] });
    }
    let prompt = stem.slice(0, items[0].index).trim();
    const lines = prompt.split(/\n/);
    if (lines.length > 1) prompt = lines.slice(0, -1).join('\n').trim();
    const matchItems = items.map((m, i) => ({
      id: stableId('m', q.id, m.groups.label, i),
      label: m.groups.label,
      text: m.groups.text.trim(),
      textEn: '',
      answer: rawAnswers[i]
    }));
    return {
      ...q,
      type: 'matching',
      stemText: prompt || stem,
      options,
      answer: rawAnswers,
      matchItems,
      matchReuseAllowed: new Set(rawAnswers).size < rawAnswers.length || !/(每个选项|每个答案).{0,8}(只能|只|仅).{0,4}一次/.test(stem),
    };
  }

  function applyEnglishMatching(q, stemEnRaw) {
    const stemEn = norm(stemEnRaw);
    if (!stemEn || q.type !== 'matching' || !q.matchItems?.length) return { q: { ...q, stemTextEn: stemEn || '' }, warning: null };
    const pattern = /(?<![A-Za-z0-9])(?<label>\d+|[A-Z])[.．、]\s*(?<text>[^\n\[\]]+?)\s*\[\s*\]/g;
    const items = [...stemEn.matchAll(pattern)];
    const labels = items.map(m => m.groups.label);
    const expected = (q.matchItems||[]).map(it => String(it.label));
    if (items.length !== expected.length || JSON.stringify(labels) !== JSON.stringify(expected)) {
      return { q: { ...q, stemTextEn: stemEn }, warning: `英文匹配题项目与中文不一致（ID:${q.id}）` };
    }
    const tail = stemEn.slice(items[items.length - 1].index + items[items.length - 1][0].length);
    const markerRe = /(?<![A-Za-z0-9])([A-Z])[.．、:：\s]\s*/g;
    const markers = [...tail.matchAll(markerRe)];
    const optionLabels = markers.map(m=>m[1]);
    const expectedOpts = (q.options||[]).map(o=>o.key);
    if (markers.length !== expectedOpts.length || JSON.stringify(optionLabels) !== JSON.stringify(expectedOpts)) {
      return { q: { ...q, stemTextEn: stemEn }, warning: `英文匹配题选项与中文不一致（ID:${q.id}）` };
    }
    const options = q.options.map((o,i)=>{
      const text = tail.slice(markers[i].index + markers[i][0].length, i + 1 < markers.length ? markers[i + 1].index : tail.length).trim();
      return { ...o, textEn: text };
    });
    let prompt = stemEn.slice(0, items[0].index).trim();
    const lines = prompt.split(/\n/);
    if (lines.length > 1) prompt = lines.slice(0, -1).join('\n').trim();
    const matchItems = q.matchItems.map((it,i)=>({ ...it, textEn: items[i].groups.text.trim() }));
    return { q: { ...q, stemTextEn: prompt || stemEn, options, matchItems }, warning: null };
  }

  for (let r = headerRow + 1; r <= maxRow; r++) {
    const row = rows.get(r);
    const typeRaw = norm(get(r,'type').text);
    const stemRaw = norm(get(r,'stem').text);
    const stemEnRaw = norm(get(r,'stemEn').text);
    const ansRaw = norm(get(r,'answer').text);
    const hasAny = typeRaw || stemRaw || ansRaw || ['A','B','C','D','E','F','G','H'].some(k => norm(get(r,'option'+k).text) || (get(r,'option'+k).images.length));
    if (!hasAny) continue;

    let qType = TYPE_MAP[typeRaw] || (typeRaw ? 'unsupported' : '');
    const options = [];
    ['A','B','C','D','E','F','G','H'].forEach((k) => {
      const got = get(r, 'option' + k);
      const gotEn = get(r, 'option' + k + 'En');
      const text = norm(got.text);
      const textEn = norm(gotEn.text);
      if (text || textEn || got.images.length) options.push({ key: k, text, textEn, images: got.images });
    });
    const answer = normalizeAnswer(get(r,'answer').text);
    const scoreNum = Number(norm(get(r,'score').text));
    const score = Number.isFinite(scoreNum) && scoreNum > 0 ? scoreNum : 1;
    const level1 = norm(get(r,'level1').text);
    const level2 = norm(get(r,'level2').text);
    const level3 = norm(get(r,'level3').text);
    const tags = norm(get(r,'tags').text) ? norm(get(r,'tags').text).split(/[；;、,，]/).map(s=>s.trim()).filter(Boolean) : [];
    const difficulty = norm(get(r,'difficulty').text);
    const statusRaw = norm(get(r,'status').text);
    const status = /停用|禁用|0|false|no/i.test(statusRaw) ? 'disabled' : 'active';
    const externalId = norm(get(r,'id').text);
    const analysis = get(r,'analysis');
    const analysisEn = get(r,'analysisEn');
    const id = externalId || uid('q');

    let q = {
      id, bankId, type: qType,
      stemText: stemRaw,
      stemTextEn: stemEnRaw,
      stemImages: get(r,'stem').images,
      options, answer, score,
      analysisText: norm(analysis.text),
      analysisTextEn: norm(analysisEn.text),
      analysisImages: analysis.images,
      level1, level2, level3, tags, difficulty, status,
      sourceRow: r, updatedAt: Date.now()
    };

    // 2668 compatibility: matching questions may be labeled 单选 with no option columns
    if ((qType === 'single' || qType === 'unsupported' || qType === 'matching') && options.length === 0) {
      const converted = tryConvertMatching(q, get(r,'answer').text);
      if (converted) q = converted;
      // apply english matching if provided
      if (q.type === 'matching' && stemEnRaw) {
        const applied = applyEnglishMatching(q, stemEnRaw);
        q = applied.q;
        if (applied.warning) warnings.push(`第${r}行：${applied.warning}`);
      }
    }

    const rowErrors = [];
    if (!q.type) rowErrors.push('题型为空或不支持');
    if (!q.stemText && q.stemImages.length === 0) rowErrors.push('题干为空');
    if (!['single','multiple','matching'].includes(q.type) && q.type) rowErrors.push(`MVP暂不导入题型：${typeRaw}`);
    if (['single','multiple'].includes(q.type)) {
      if (q.options.length < 2) rowErrors.push('有效选项少于2个');
      if (q.answer.length === 0) rowErrors.push('正确答案为空');
      const keys = new Set(q.options.map(o => o.key));
      const badAns = q.answer.filter(a => !keys.has(a));
      if (badAns.length) rowErrors.push(`答案不在选项内：${badAns.join('')}`);
      if (q.type === 'single' && q.answer.length !== 1) rowErrors.push('单选题答案应为1个');
      if (q.type === 'multiple' && q.answer.length < 2) rowErrors.push('多选题答案应至少2个');
    }
    if (q.type === 'matching') {
      if (!q.matchItems || q.matchItems.length < 2) rowErrors.push('匹配题项目不足');
      if (q.options.length < 2) rowErrors.push('匹配题候选项不足');
      if (q.answer.length !== q.matchItems?.length) rowErrors.push('匹配题答案数量不匹配');
      // sanity: english must align if present
      if (q.stemTextEn && q.matchItems.some(it => !it.textEn)) warnings.push(`第${r}行：匹配题英文项目不完整（ID:${q.id}）`);
      if (q.stemTextEn && q.options.some(o => !o.textEn)) warnings.push(`第${r}行：匹配题英文候选项不完整（ID:${q.id}）`);
    }

    // english completeness warning for choice questions
    if (['single','multiple'].includes(q.type)) {
      const hasAnyEn = !!q.stemTextEn || (q.options||[]).some(o=>o.textEn) || !!q.analysisTextEn;
      const missing = [];
      if (hasAnyEn && !q.stemTextEn) missing.push('题干英文');
      (q.options||[]).forEach(o=>{ if (hasAnyEn && !o.textEn) missing.push(`选项${o.key}英文`); });
      if (missing.length) warnings.push(`第${r}行：英文不完整（${missing.slice(0,3).join('、')}${missing.length>3?'等':''}）`);
    }

    if (rowErrors.length) {
      errors.push({ row: r, type: typeRaw, stem: stemRaw.slice(0, 60), messages: rowErrors });
      skipped++;
      continue;
    }

    questions.push(q);
  }

  const seen = new Set();
  for (const q of questions) {
    if (seen.has(q.id)) warnings.push(`题目ID重复：${q.id}（后续导入时将按更新处理）`);
    seen.add(q.id);
  }

  return {
    questions,
    imageAssets,
    errors,
    warnings,
    summary: {
      totalRows: Math.max(0, maxRow - headerRow),
      parsed: questions.length,
      skipped,
      images: imageAssets.length,
      single: questions.filter(q => q.type === 'single').length,
      multiple: questions.filter(q => q.type === 'multiple').length,
      matching: questions.filter(q => q.type === 'matching').length,
      withImages: questions.filter(q => q.stemImages.length || q.options.some(o => o.images.length) || (q.analysisImages||[]).length).length,
      withEnglish: questions.filter(q => q.stemTextEn || (q.options||[]).some(o=>o.textEn) || q.analysisTextEn || (q.matchItems||[]).some(it=>it.textEn)).length,
      sheetName
    }
  };
}

export async function buildTemplateWorkbook() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('题库模板v3');
  ws.columns = [
    { header: '题目ID', key: 'id', width: 16 },
    { header: '题型', key: 'type', width: 10 },
    { header: '题目（中文）', key: 'stem', width: 48 },
    { header: '题目（英文）', key: 'stemEn', width: 48 },
    { header: '选项A', key: 'a', width: 20 },
    { header: '选项A（英文）', key: 'aEn', width: 20 },
    { header: '选项B', key: 'b', width: 20 },
    { header: '选项B（英文）', key: 'bEn', width: 20 },
    { header: '选项C', key: 'c', width: 20 },
    { header: '选项C（英文）', key: 'cEn', width: 20 },
    { header: '选项D', key: 'd', width: 20 },
    { header: '选项D（英文）', key: 'dEn', width: 20 },
    { header: '选项E', key: 'e', width: 16 },
    { header: '选项E（英文）', key: 'eEn', width: 16 },
    { header: '选项F', key: 'f', width: 16 },
    { header: '选项F（英文）', key: 'fEn', width: 16 },
    { header: '正确答案', key: 'answer', width: 12 },
    { header: '得分', key: 'score', width: 8 },
    { header: '解析', key: 'analysis', width: 36 },
    { header: '解析（英文）', key: 'analysisEn', width: 36 },
    { header: '一级章节', key: 'level1', width: 18 },
    { header: '二级章节', key: 'level2', width: 18 },
    { header: '三级章节', key: 'level3', width: 18 },
    { header: '标签', key: 'tags', width: 18 },
    { header: '难易程度', key: 'difficulty', width: 10 },
    { header: '状态', key: 'status', width: 10 }
  ];
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.addRow({ id: 'Q-0001', type: '单选', stem: '以下哪项是正确的？', stemEn: 'Which of the following is correct?', a: '选项1', aEn:'Option 1', b: '选项2', bEn:'Option 2', c: '选项3', cEn:'Option 3', d: '选项4', dEn:'Option 4', answer: 'B', score: 1, analysis: 'B 是正确答案。', analysisEn:'Option B is correct.', level1: '示例章节', level2: '基础', level3: '', tags: '示例', difficulty: '易', status: '启用' });
  ws.addRow({ id: 'Q-0002', type: '多选', stem: '以下哪些是偶数？', stemEn: 'Which of the following are even numbers?', a: '1', aEn:'1', b: '2', bEn:'2', c: '3', cEn:'3', d: '4', dEn:'4', answer: 'BD', score: 1, analysis: '2 和 4 是偶数。', analysisEn:'2 and 4 are even numbers.', level1: '示例章节', level2: '基础', level3: '', tags: '示例', difficulty: '易', status: '启用' });
  const matchCn = '将以下编号项目与描述匹配：\n1.密码[]\n2.ID卡[]\n3.指纹[]\n分类\nA.你有什么\nB.你知道什么\nC.你是什么';
  const matchEn = 'Match the following numbered items with descriptions:\n1.Password[]\n2.ID card[]\n3.Fingerprint[]\nCategory\nA.Something you have\nB.Something you know\nC.Something you are';
  ws.addRow({ id: 'Q-0003', type: '单选', stem: matchCn, stemEn: matchEn, a:'',b:'',c:'',d:'',answer: 'B;A;C', score: 1, analysis: '密码-知道；ID卡-拥有；指纹-生物特征。', analysisEn:'Password-know; ID card-have; Fingerprint-are.', level1: '示例章节', level2: '匹配题', level3: '', tags: '示例', difficulty: '中', status: '启用' });
  ws.addRow({ id: '', type: '说明', stem: '1) 题目ID用于更新/勘误，留空自动生成。2) 题型支持单选/多选/匹配（MVP）；答案：单选A，多选ACD，匹配按项目顺序填B;A;C。3) 英文列可选：题目（英文）/选项X（英文）/解析（英文）都支持；不填则仅中文。4) 匹配题中英文的编号、选项字母、数量、答案映射必须一致。5) 题目/选项可插入图片。6) 可直接导入2668同款模板。', answer:'', analysis:'', level1:'', level2:'', level3:'' });
  ws.getRow(5).font = { color: { argb: 'FF6B7F7B' }, italic: true };
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
