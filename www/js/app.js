// PDF الحرّ — محرر PDF يعمل دون إنترنت
import * as pdfjsLib from '../lib/pdf.min.mjs';
const LIB = new URL('../lib/', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = LIB + 'pdf.worker.min.mjs';

const $ = s => document.querySelector(s);
const Bridge = window.SahlAndroid || null;
const arNum = n => new Intl.NumberFormat('ar-EG').format(n);
const b64 = u8 => { let s = '', C = 0x8000; for (let i = 0; i < u8.length; i += C) s += String.fromCharCode.apply(null, u8.subarray(i, i + C)); return btoa(s); };

/* ===== الحالة ===== */
let rawBytes = null, pdf = null, numPages = 1, pageNum = 1, scale = 1, fitScale = 1;
let password = null, wasLocked = false;
let activeTool = 'move';
let ann = {};               // { page: [ {type,x,y,w,h,text,color,size} ] } — إحداثيات نسبية 0..1
let undoStack = [];
let textColor = '#111111', textSize = 2.6;
let selected = null;

const canvas = $('#canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true }), overlay = $('#overlay');
const stage = $('#stage');

/* ===== أدوات ===== */
function showLoad(t) { $('#loadTxt').textContent = t || 'جارٍ المعالجة…'; $('#load').hidden = false; }
function hideLoad() { $('#load').hidden = true; }
let toastT;
function toast(msg, kind) {
  const el = $('#toast');
  el.className = 'toast on ' + (kind || '');
  el.innerHTML = '<svg class="ic"><use href="#i-' + (kind === 'ok' ? 'save' : kind === 'err' ? 'close' : 'file') + '"/></svg>';
  el.appendChild(document.createTextNode(msg));
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2600);
}

/* ===== الافتتاحية ===== */
setTimeout(() => $('#splash').classList.add('gone'), 1300);

/* ===== فتح الملف ===== */
$('#file').addEventListener('change', e => { if (e.target.files[0]) openFile(e.target.files[0]); });
const drop = $('#drop');
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('drag'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('drag'); }));
drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) openFile(f); });

async function openFile(file) {
  if (!/pdf$/i.test(file.name) && file.type !== 'application/pdf') { toast('الرجاء اختيار ملف PDF', 'err'); return; }
  showLoad('جارٍ فتح الملف…');
  try {
    rawBytes = new Uint8Array(await file.arrayBuffer());
    openBytes(file.name);
  } catch (err) { hideLoad(); toast('تعذّر قراءة الملف', 'err'); console.error(err); }
}
async function openBytes(name) {
  $('#fname').textContent = name;
  password = null; wasLocked = false;
  try { await tryLoad(); }
  catch (err) { if (isPwError(err)) { hideLoad(); wasLocked = true; askPassword(''); } else { hideLoad(); toast('تعذّر فتح الملف', 'err'); console.error(err); } }
}
function isPwError(e) { return e && (e.name === 'PasswordException' || (e.code != null && (e.code === 1 || e.code === 2)) || /password/i.test(e.message || '')); }

async function tryLoad() {
  const task = pdfjsLib.getDocument({
    data: rawBytes.slice(), password: password || undefined,
    cMapUrl: LIB + 'cmaps/', cMapPacked: true, standardFontDataUrl: LIB + 'standard_fonts/'
  });
  pdf = await task.promise;
  numPages = pdf.numPages; pageNum = 1; ann = {}; undoStack = []; scale = 1;
  $('#tot').textContent = arNum(numPages);
  $('#lockBadge').classList.toggle('on', wasLocked);
  if (wasLocked) toast('فُتح الملف وفُكّ إغلاقه', 'ok');
  enterWork();
  await renderPage();
  hideLoad();
  showFirstHint();
}

/* ===== كلمة السر ===== */
function askPassword(err) { $('#pwErr').textContent = err || ''; $('#pwInput').value = ''; $('#pwScrim').hidden = false; setTimeout(() => $('#pwInput').focus(), 200); }
$('#pwGo').addEventListener('click', submitPw);
$('#pwInput').addEventListener('keydown', e => { if (e.key === 'Enter') submitPw(); });
async function submitPw() {
  password = $('#pwInput').value;
  if (!password) { $('#pwErr').textContent = 'أدخل كلمة السر'; return; }
  $('#pwScrim').hidden = true; showLoad('جارٍ فتح الملف…');
  try { wasLocked = true; await tryLoad(); }
  catch (err) { hideLoad(); if (isPwError(err)) askPassword('كلمة السر غير صحيحة، جرّب مرة أخرى'); else toast('تعذّر الفتح', 'err'); }
}
const COMMON = ['1234', '12345', '123456', '1234567', '12345678', '123456789', '0000', '00000', '000000', '1111', '111111', '112233', '121212', 'password', 'Password', 'PASSWORD', 'pass', 'admin', 'user', 'pdf', 'PDF', '123', '321', 'qwerty', 'abc123', '123123', '654321', 'iloveyou', 'welcome', 'admin123', '12341234', '147258', '789456', '1q2w3e4r'];
$('#pwAuto').addEventListener('click', async () => {
  $('#pwScrim').hidden = true; showLoad('محاولة فتح تلقائي…');
  const list = COMMON.concat([($('#fname').textContent || '').replace(/\.pdf$/i, '')]);
  for (let i = 0; i < list.length; i++) {
    $('#loadTxt').textContent = 'تجربة كلمة (' + arNum(i + 1) + '/' + arNum(list.length) + ')…';
    try { password = list[i]; wasLocked = true; await tryLoad(); return; }
    catch (err) { if (!isPwError(err)) { hideLoad(); toast('تعذّر الفتح', 'err'); return; } }
  }
  hideLoad(); askPassword('لم تنجح الكلمات الشائعة. أدخلها يدويًا.');
});

/* ===== الواجهة ===== */
function enterWork() { $('#home').hidden = true; $('#work').hidden = false; setTool('move'); }
$('#closeDoc').addEventListener('click', () => {
  $('#work').hidden = true; $('#home').hidden = false;
  pdf = null; rawBytes = null; ann = {}; $('#lockBadge').classList.remove('on'); $('#file').value = '';
});

/* ===== رسم الصفحة ===== */
let curPage = null;
async function renderPage() {
  if (!pdf) return;
  curPage = await pdf.getPage(pageNum);
  const un = curPage.getViewport({ scale: 1 });
  const avail = stage.clientWidth - 24;
  fitScale = Math.min(2.0, Math.max(.3, avail / un.width));
  const vp = curPage.getViewport({ scale: fitScale * scale });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(vp.width * dpr); canvas.height = Math.floor(vp.height * dpr);
  canvas.style.width = vp.width + 'px'; canvas.style.height = vp.height + 'px';
  overlay.style.width = vp.width + 'px'; overlay.style.height = vp.height + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  await curPage.render({ canvasContext: ctx, viewport: vp }).promise;
  $('#cur').textContent = arNum(pageNum);
  $('#prev').disabled = pageNum <= 1; $('#next').disabled = pageNum >= numPages;
  drawAnns();
}
$('#prev').addEventListener('click', () => { if (pageNum > 1) { pageNum--; renderPage(); } });
$('#next').addEventListener('click', () => { if (pageNum < numPages) { pageNum++; renderPage(); } });
$('#zin').addEventListener('click', () => { scale = Math.min(3, scale + .2); renderPage(); });
$('#zout').addEventListener('click', () => { scale = Math.max(.5, scale - .2); renderPage(); });
let rz; window.addEventListener('resize', () => { if (pdf) { clearTimeout(rz); rz = setTimeout(renderPage, 200); } });

/* ===== الأدوات ===== */
document.querySelectorAll('.tool').forEach(b => b.addEventListener('click', () => {
  const t = b.dataset.tool;
  if (t === 'undo') { undo(); return; }
  setTool(t);
}));
function setTool(t) {
  activeTool = t;
  document.querySelectorAll('.tool').forEach(x => x.classList.toggle('active', x.dataset.tool === t && t !== 'undo'));
  overlay.className = 'tool-' + t;
  selectAnn(null);
  $('#props').classList.toggle('on', t === 'text');
  if (t === 'text') hint('انقر على أيّ موضع لإضافة نص');
  else if (t === 'cover') hint('اسحب فوق ما تريد مسحه');
  else if (t === 'replace') hint('اسحب فوق الكلمة، ثم اكتب البديل');
  else hideHint();
}
function toFrac(px, py) { const r = overlay.getBoundingClientRect(); return { x: (px - r.left) / r.width, y: (py - r.top) / r.height }; }

/* ===== السحب لإنشاء التحرير ===== */
let draw = null, rubber = null;
overlay.addEventListener('pointerdown', e => {
  if (e.target.closest('.ann')) return;
  if (activeTool === 'text') {
    const f = toFrac(e.clientX, e.clientY);
    addAnn({ type: 'text', x: f.x, y: f.y, text: '', color: textColor, size: textSize }, true); return;
  }
  if (activeTool === 'cover' || activeTool === 'replace') {
    overlay.setPointerCapture(e.pointerId);
    const f = toFrac(e.clientX, e.clientY);
    draw = { x0: f.x, y0: f.y, mode: activeTool };
    rubber = document.createElement('div'); rubber.className = 'rubber'; overlay.appendChild(rubber);
  }
});
overlay.addEventListener('pointermove', e => {
  if (!draw) return;
  const f = toFrac(e.clientX, e.clientY), r = overlay.getBoundingClientRect();
  const x = Math.min(draw.x0, f.x), y = Math.min(draw.y0, f.y), w = Math.abs(f.x - draw.x0), h = Math.abs(f.y - draw.y0);
  rubber.style.left = x * r.width + 'px'; rubber.style.top = y * r.height + 'px';
  rubber.style.width = w * r.width + 'px'; rubber.style.height = h * r.height + 'px';
});
overlay.addEventListener('pointerup', e => {
  if (!draw) return;
  const f = toFrac(e.clientX, e.clientY);
  const x = Math.min(draw.x0, f.x), y = Math.min(draw.y0, f.y), w = Math.abs(f.x - draw.x0), h = Math.abs(f.y - draw.y0);
  if (rubber) { rubber.remove(); rubber = null; }
  const mode = draw.mode; draw = null;
  if (w < .004 || h < .004) return;
  addAnn({ type: 'cover', x, y, w, h, color: sampleBg(x, y, w) }, false);
  if (mode === 'replace') addAnn({ type: 'text', x: x + w, y: y + h * .1, text: '', color: '#111111', size: Math.max(1.6, h * 100 * .72) }, true);
});
function sampleBg(x, y, w) {
  try {
    const px = Math.min(canvas.width - 1, Math.max(0, Math.floor((x + w + .012) * canvas.width)));
    const py = Math.min(canvas.height - 1, Math.max(0, Math.floor(y * canvas.height)));
    const d = ctx.getImageData(px, py, 1, 1).data;
    return 'rgb(' + d[0] + ',' + d[1] + ',' + d[2] + ')';
  } catch (e) { return '#ffffff'; }
}

/* ===== إدارة التحرير ===== */
function pageAnns() { return ann[pageNum] || (ann[pageNum] = []); }
function addAnn(a, focusIt) {
  pageAnns().push(a);
  undoStack.push({ page: pageNum, index: pageAnns().length - 1 });
  drawAnns();
  if (focusIt) {
    const el = overlay.querySelector('.ann[data-i="' + (pageAnns().length - 1) + '"] .ed');
    if (el) { el.focus(); caretEnd(el); selectAnn(pageAnns().length - 1); }
  }
}
function undo() {
  const last = undoStack.pop();
  if (!last) { toast('لا يوجد ما يُتراجع عنه'); return; }
  const arr = ann[last.page];
  if (arr && last.index < arr.length) { arr.splice(last.index, 1); reindex(last.page, last.index); }
  if (last.page === pageNum) drawAnns();
}
function reindex(page, from) { undoStack = undoStack.map(u => (u.page === page && u.index > from) ? { page: u.page, index: u.index - 1 } : u); }
function selectAnn(i) { selected = i; drawAnns(); }

function drawAnns() {
  overlay.querySelectorAll('.ann').forEach(n => n.remove());
  const r = overlay.getBoundingClientRect();
  pageAnns().forEach((a, i) => {
    const el = document.createElement('div');
    el.className = 'ann ' + a.type + (selected === i ? ' sel' : '');
    el.dataset.i = i;
    el.style.left = (a.x * 100) + '%'; el.style.top = (a.y * 100) + '%';
    if (a.type === 'cover') { el.style.width = (a.w * 100) + '%'; el.style.height = (a.h * 100) + '%'; el.style.background = a.color; }
    else {
      const ed = document.createElement('div');
      ed.className = 'ed'; ed.contentEditable = 'true'; ed.textContent = a.text;
      ed.style.fontSize = (a.size / 100 * r.height) + 'px'; ed.style.color = a.color;
      ed.addEventListener('input', () => { a.text = ed.textContent; });
      ed.addEventListener('focus', () => { selectAnn(i); textColor = a.color; textSize = a.size; syncProps(); $('#props').classList.add('on'); });
      el.appendChild(ed);
    }
    const del = document.createElement('button'); del.className = 'del'; del.textContent = '×';
    del.addEventListener('pointerdown', ev => { ev.stopPropagation(); ev.preventDefault(); });
    del.addEventListener('click', ev => { ev.stopPropagation(); pageAnns().splice(i, 1); reindex(pageNum, i); undoStack = undoStack.filter(u => !(u.page === pageNum && u.index === i)); selected = null; drawAnns(); });
    el.appendChild(del);
    enableDrag(el, a);
    overlay.appendChild(el);
  });
}
function enableDrag(el, a) {
  let moving = false, sx, sy, ox, oy, rect;
  el.addEventListener('pointerdown', e => {
    if (e.target.classList.contains('del')) return;
    if (a.type === 'text' && e.target.classList.contains('ed') && document.activeElement === e.target) return;
    moving = true; el.setPointerCapture(e.pointerId);
    rect = overlay.getBoundingClientRect(); sx = e.clientX; sy = e.clientY; ox = a.x; oy = a.y;
    selectAnn(+el.dataset.i); e.stopPropagation();
  });
  el.addEventListener('pointermove', e => {
    if (!moving) return;
    a.x = Math.max(0, Math.min(1, ox + (e.clientX - sx) / rect.width));
    a.y = Math.max(0, Math.min(1, oy + (e.clientY - sy) / rect.height));
    el.style.left = (a.x * 100) + '%'; el.style.top = (a.y * 100) + '%';
  });
  el.addEventListener('pointerup', () => { moving = false; });
  if (a.type === 'text') { const ed = el.querySelector('.ed'); ed.addEventListener('dblclick', () => ed.focus()); }
}
function caretEnd(el) { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }

$('#fsize').addEventListener('input', e => {
  textSize = parseFloat(e.target.value);
  if (selected != null && pageAnns()[selected] && pageAnns()[selected].type === 'text') { pageAnns()[selected].size = textSize; drawAnns(); }
});
$('#swatch').addEventListener('click', e => {
  const sw = e.target.closest('.sw'); if (!sw) return;
  document.querySelectorAll('.sw').forEach(x => x.classList.remove('on')); sw.classList.add('on');
  textColor = sw.dataset.c;
  if (selected != null && pageAnns()[selected] && pageAnns()[selected].type === 'text') { pageAnns()[selected].color = textColor; drawAnns(); }
});
function syncProps() { $('#fsize').value = textSize; document.querySelectorAll('.sw').forEach(x => x.classList.toggle('on', x.dataset.c === textColor)); }

/* ===== تلميحات ===== */
let hintT;
function hint(t) { const h = $('#hint'); h.textContent = t; h.classList.add('on'); clearTimeout(hintT); hintT = setTimeout(hideHint, 2600); }
function hideHint() { $('#hint').classList.remove('on'); }
function showFirstHint() { try { if (!localStorage.getItem('pdfhurr_seen')) { hint('اختر أداة من الشريط، ثم عدّل مباشرة على الصفحة'); localStorage.setItem('pdfhurr_seen', '1'); } } catch (e) {} }

/* ===== بناء الملف المحرَّر ===== */
async function buildPdf() {
  if (document.activeElement && document.activeElement.classList.contains('ed')) document.activeElement.blur();
  const { PDFDocument } = window.PDFLib;
  const out = await PDFDocument.create();
  const SCALE = 2;
  for (let p = 1; p <= numPages; p++) {
    $('#loadTxt').textContent = 'معالجة صفحة ' + arNum(p) + ' من ' + arNum(numPages) + '…';
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: SCALE });
    const cv = document.createElement('canvas'); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
    const cc = cv.getContext('2d');
    await page.render({ canvasContext: cc, viewport: vp }).promise;
    (ann[p] || []).forEach(a => {
      if (a.type === 'cover') { cc.fillStyle = a.color; cc.fillRect(a.x * cv.width, a.y * cv.height, a.w * cv.width, a.h * cv.height); }
      else if (a.type === 'text' && a.text.trim()) {
        const fs = a.size / 100 * cv.height;
        cc.font = '600 ' + fs + 'px Tajawal,"Segoe UI",sans-serif';
        cc.fillStyle = a.color; cc.direction = 'rtl'; cc.textAlign = 'right'; cc.textBaseline = 'top';
        a.text.split('\n').forEach((ln, li) => cc.fillText(ln, a.x * cv.width, a.y * cv.height + li * fs * 1.3));
      }
    });
    const jpg = cv.toDataURL('image/jpeg', 0.92);
    const img = await out.embedJpg(jpg);
    out.addPage([cv.width, cv.height]).drawImage(img, { x: 0, y: 0, width: cv.width, height: cv.height });
  }
  return await out.save();
}
function outName() { return ($('#fname').textContent || 'ملف').replace(/\.pdf$/i, '') + ' — الحر.pdf'; }

$('#saveBtn').addEventListener('click', async () => {
  if (!pdf) return;
  showLoad('جارٍ تجهيز الملف…');
  try {
    const bytes = await buildPdf(); hideLoad();
    if (Bridge && Bridge.saveFile) {
      const r = Bridge.saveFile(outName(), b64(bytes), 'application/pdf');
      toast(r === 'saved' ? 'حُفظ في «التنزيلات ⟋ PDF الحر»' : r === 'shared' ? 'اختر مكان الحفظ' : 'تعذّر الحفظ', r ? 'ok' : 'err');
    } else { browserDownload(bytes, outName()); toast('تمّ تنزيل الملف', 'ok'); }
  } catch (err) { hideLoad(); console.error(err); toast('تعذّر الحفظ', 'err'); }
});
$('#shareBtn').addEventListener('click', async () => {
  if (!pdf) return;
  showLoad('جارٍ تجهيز الملف…');
  try {
    const bytes = await buildPdf(); hideLoad();
    if (Bridge && Bridge.shareFile) { if (!Bridge.shareFile(outName(), b64(bytes), 'application/pdf')) toast('تعذّرت المشاركة', 'err'); }
    else browserDownload(bytes, outName());
  } catch (err) { hideLoad(); console.error(err); toast('تعذّرت المشاركة', 'err'); }
});
function browserDownload(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
}

/* ===== زر الرجوع في أندرويد ===== */
window.sahlBack = () => {
  if (!$('#pwScrim').hidden) { $('#pwScrim').hidden = true; return 1; }
  if (!$('#work').hidden) { $('#closeDoc').click(); return 1; }
  return 0;
};

/* ===== الملف الوارد من المشاركة/الفتح الخارجي ===== */
window.sahlIncoming = async () => {
  if (!Bridge || !Bridge.takeIncoming) return;
  let info; try { info = JSON.parse(Bridge.takeIncoming() || '{}'); } catch (e) { return; }
  if (!info.url) return;
  showLoad('جارٍ فتح الملف…');
  try {
    const res = await fetch(info.url);
    rawBytes = new Uint8Array(await res.arrayBuffer());
    openBytes(info.name || 'ملف.pdf');
  } catch (e) { hideLoad(); toast('تعذّر فتح الملف الوارد', 'err'); }
};
// هل فُتح التطبيق بملف وارد؟
try { if (Bridge && Bridge.hasIncoming && Bridge.hasIncoming()) window.sahlIncoming(); } catch (e) {}
