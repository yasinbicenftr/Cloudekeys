'use strict';
// Başka bir sitenin içine gömülürse çalışma (sahte sayfa arkasına gizlenip tıklatma saldırısı).
if (window.top !== window.self) { document.documentElement.textContent = ''; throw new Error('gömülü çalışmaz'); }
/* Keys — kendi API anahtarınla çalışan kişisel sohbet uygulaması.
   Dış kütüphane yoktur. Ağ isteği yalnızca aşağıdaki API adresine gider. */

const API = 'https://api.anthropic.com/v1';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------- Ayarlar (bu cihazda) ---------- */
const LS = 'fener.'; // ilk sürümün depo adı; değişirse kayıtlı sohbetler ve anahtar görünmez olur
const get = (k, d) => { try { const v = localStorage.getItem(LS + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const set = (k, v) => { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch { toast('Cihazın depolama alanı dolu görünüyor.'); } };

/* ---------- Fiyatlar: 1 milyon token için dolar [giriş, önbelleğe yazma, önbellekten okuma, çıkış] ----------
   Aralık 2026 itibarıyla. Değişirse buradan güncelle: https://platform.claude.com/docs/en/about-claude/pricing */
const PRICES = {
  'claude-fable-5-2': [8, 10, .2, 40], 'claude-mythos-5-2': [8, 10, .2, 40],
  'claude-fable-5-1': [10, 12.5, .25, 50], 'claude-mythos-5-1': [10, 12.5, .25, 50],
  'claude-fable-5': [10, 12.5, 1, 50], 'claude-mythos-5': [10, 12.5, 1, 50],
  'claude-opus-5-5': [4, 5, .2, 20], 'claude-opus-5': [5, 6.25, .5, 25],
  'claude-opus-4-8': [5, 6.25, .5, 25], 'claude-opus-4-7': [5, 6.25, .5, 25],
  'claude-opus-4-6': [5, 6.25, .5, 25], 'claude-opus-4-5': [5, 6.25, .5, 25],
  'claude-opus-4-1': [15, 18.75, 1.5, 75], 'claude-opus-4': [15, 18.75, 1.5, 75],
  'claude-sonnet-5-5': [2, 2.5, .1, 10], 'claude-sonnet-5': [2, 2.5, .2, 10],
  'claude-sonnet-4-6': [3, 3.75, .3, 15], 'claude-sonnet-4-5': [3, 3.75, .3, 15], 'claude-sonnet-4': [3, 3.75, .3, 15],
  'claude-haiku-5-5': [.1, .125, .01, .5], 'claude-haiku-4-5': [1, 1.25, .1, 5]
};
const HAIKU55_LONG = [.5, .625, .05, 2.5]; // 100 bin tokenı aşan isteklerde
const SEARCH_PRICE = .01; // arama başına
function priceOf(id) {
  let best = null;
  // Model adı tam olarak ya da sonuna tarih eklenmiş haliyle eşleşmeli; bilinmeyen modelde fiyat gösterilmez.
  for (const k in PRICES) if (id === k || (id.startsWith(k + '-') && /^\d{8}$/.test(id.slice(k.length + 1)))) best = k;
  return best ? PRICES[best] : null;
}
function costOf(id, u) {
  let p = priceOf(id); if (!p || !u) return null;
  const i = u.input_tokens || 0, w = u.cache_creation_input_tokens || 0, r = u.cache_read_input_tokens || 0;
  if (id.startsWith('claude-haiku-5-5') && i + w + r > 100000) p = HAIKU55_LONG;
  return (i * p[0] + w * p[1] + r * p[2] + (u.output_tokens || 0) * p[3]) / 1e6 + ((u.server_tool_use || {}).web_search_requests || 0) * SEARCH_PRICE;
}
const money = v => '$' + (v === 0 ? '0' : v < .01 ? v.toFixed(4) : v.toFixed(2)).replace('.', ',');
const monthKey = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const spent = () => get('spend', {})[monthKey()] || 0;
function addSpend(v) { const s = get('spend', {}); s[monthKey()] = (s[monthKey()] || 0) + v; set('spend', s); paintSpend(); }
function paintSpend() { $('#month').textContent = 'Bu ay ' + money(spent()); $('#spent').textContent = 'Bu ay yaklaşık ' + money(spent()); }

/* ---------- Modeller ---------- */
const FALLBACK = [['claude-fable-5-2', 'Claude Fable 5.2'], ['claude-opus-5-5', 'Claude Opus 5.5'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5'], ['claude-haiku-5-5', 'Claude Haiku 5.5']]
  .map(([id, display_name]) => ({ id, display_name, max_tokens: 128000, adaptive: true, effort: ['low', 'medium', 'high'], web: true }));
const LINES = { fable: 'En zor işler için, en pahalısı', mythos: 'Özel erişimli model', opus: 'Karmaşık işler için güçlü', sonnet: 'Günlük işler için dengeli', haiku: 'En hızlı ve en ucuz' };
const EFF = { low: 'Düşük', medium: 'Orta', high: 'Yüksek', xhigh: 'Çok yüksek', max: 'En yüksek' };
const lineOf = id => (id.match(/fable|mythos|opus|sonnet|haiku/) || [''])[0];
let models = get('models', null) || FALLBACK;
const modelNow = () => models.find(m => m.id === get('model', 'claude-sonnet-5-5')) || models.find(m => lineOf(m.id) === 'sonnet') || models[0];
const short = m => m.display_name.replace(/^Claude\s+/, '');

const headers = key => ({ 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });

async function loadModels(key) {
  const out = []; let after = '';
  for (let n = 0; n < 5; n++) {
    const r = await fetch(API + '/models?limit=100' + (after ? '&after_id=' + encodeURIComponent(after) : ''), { headers: headers(key) });
    if (!r.ok) throw await apiError(r);
    const j = await r.json(); out.push(...j.data);
    if (!j.has_more) break; after = j.last_id;
  }
  if (!out.length) return;
  models = out.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).map(m => {
    const c = m.capabilities || {}, ok = x => !!(x && x.supported);
    return {
      id: m.id, display_name: m.display_name || m.id, max_tokens: m.max_tokens || 0,
      adaptive: ok(((c.thinking || {}).types || {}).adaptive),
      effort: ok(c.effort) ? Object.keys(EFF).filter(k => ok(c.effort[k])) : [],
      web: c.server_tools ? ok(c.server_tools.web_search) : true
    };
  });
  set('models', models); paintTools();
}

/* ---------- Hatalar ---------- */
class ApiErr extends Error { constructor(msg, code) { super(msg); this.code = code; } }
function explain(status, type, msg) {
  msg = msg || '';
  if (/credit balance/i.test(msg)) return 'Hesabında bakiye kalmamış. Claude Console\'dan kredi yükleyip tekrar dene.';
  if (/web.?search/i.test(msg) && /enabled/i.test(msg)) return 'Web araması hesabında kapalı. Console ayarlarından açabilir ya da Web düğmesini kapatabilirsin.';
  if (status === 401 || type === 'authentication_error') return 'API anahtarı kabul edilmedi. Ayarlardan anahtarı kontrol et.';
  if (status === 403 || type === 'permission_error') return 'Bu anahtarın bu işlem için izni yok.';
  if (status === 404 || type === 'not_found_error') return 'Bu model hesabında kullanılamıyor. Başka bir model seç.';
  if (status === 413 || type === 'request_too_large') return 'Gönderilen dosyalar çok büyük. Daha küçük dosyayla dene.';
  if (status === 429 || type === 'rate_limit_error') return 'Kısa sürede çok istek gitti ya da hesap sınırına ulaşıldı. Biraz bekleyip tekrar dene.';
  if (status === 529 || type === 'overloaded_error') return 'Servis şu an yoğun. Birazdan tekrar dene.';
  if (/prompt is too long|context/i.test(msg)) return 'Bu sohbet modelin sınırını aştı. Yeni bir sohbet başlat.';
  if (status >= 500 || type === 'api_error') return 'Serviste geçici bir sorun var. Birazdan tekrar dene.';
  return 'İstek kabul edilmedi: ' + msg;
}
async function apiError(r) { let e = {}; try { e = (await r.json()).error || {}; } catch { } return new ApiErr(explain(r.status, e.type, e.message), r.status); }
const netMsg = e => e instanceof ApiErr ? e.message : navigator.onLine === false ? 'İnternet bağlantısı yok.' : 'Bağlantı kesildi. Tekrar dene.';

/* ---------- Sohbet deposu (IndexedDB) ---------- */
let db;
const openDb = () => new Promise((ok, no) => {
  const r = indexedDB.open('fener', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('chats', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const tx = (mode, fn) => new Promise((ok, no) => {
  const t = db.transaction('chats', mode), q = fn(t.objectStore('chats'));
  t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error);
});
const save = c => tx('readwrite', s => s.put(c)).catch(() => toast('Sohbet kaydedilemedi. Cihazda yer açman gerekebilir.'));

let chats = [];      // en yeni üstte
let cur = null;      // açık sohbet
let pending = [];    // gönderilecek dosyalar
let job = null;      // süren cevap {ctrl, chat, msg}

/* ---------- Metin biçimleme (önce her şey güvenli hale getirilir) ---------- */
const goodUrl = u => /^(https?:|mailto:)/i.test(u);
const C0 = '', C1 = '', H0 = '', H1 = '';
const strip = s => s.replace(/[-]/g, '');

function inline(raw, src) {
  const hold = [], keep = h => H0 + (hold.push(h) - 1) + H1;
  let s = raw.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, t, c) => keep('<code>' + esc(strip(c).trim()) + '</code>'));
  s = esc(s);
  const link = (t, u) => goodUrl(u) ? keep('<a href="' + u + '" target="_blank" rel="noopener noreferrer">') + t + keep('</a>') : t;
  s = s.replace(/!?\[([^\]\n]*)\]\(([^\s)]+)(?:\s+&quot;[^)]*&quot;)?\)/g, (_, t, u) => link(t || u, u));
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<-]+[^\s<.,;:!?)-])/g, (_, a, u) => a + link(u, u));
  s = s.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>').replace(/(^|[^\w*])\*(?=[^\s*])([^*]*[^\s*])\*(?![\w*])/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_(?=[^\s_])([^_]*[^\s_])_(?!\w)/g, '$1<em>$2</em>').replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
  s = s.replace(/(\d+)/g, (_, n) => { const x = src[n]; return x ? '<a class="cite" href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(x.title) + '">' + (+n + 1) + '</a>' : ''; });
  s = s.replace(/(\d+)/g, (_, n) => hold[n]);
  return s.replace(/\n/g, '<br>');
}
const LI = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/, FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)/, HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const cells = l => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));

function blocks(L, src, deep = 0) {
  if (deep > 12) return '<p>' + inline(L.join('\n'), src) + '</p>'; // aşırı iç içe metin uygulamayı dondurmasın
  let h = '', i = 0;
  while (i < L.length) {
    const l = L[i]; let m;
    if (!l.trim()) { i++; continue; }
    if ((m = l.match(FENCE))) {
      const body = [], end = new RegExp('^\\s*' + (m[1][0] === '`' ? '`' : '~') + '{' + m[1].length + ',}\\s*$');
      for (i++; i < L.length && !end.test(L[i]); i++) body.push(L[i]); i++;
      h += '<div class="cb"><header><span>' + esc(m[2] || 'metin') + '</span><button data-act="copycode">Kopyala</button></header><pre><code>' + esc(strip(body.join('\n'))) + '</code></pre></div>'; continue;
    }
    if ((m = l.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*$/))) { const n = Math.min(m[1].length, 4); h += '<h' + n + '>' + inline(m[2], src) + '</h' + n + '>'; i++; continue; }
    if (HR.test(l)) { h += '<hr>'; i++; continue; }
    if (l.includes('|') && i + 1 < L.length && L[i + 1].includes('-') && SEP.test(L[i + 1]) && cells(l).length === cells(L[i + 1]).length) {
      h += '<div class="tw"><table><thead><tr>' + cells(l).map(c => '<th>' + inline(c, src) + '</th>').join('') + '</tr></thead><tbody>';
      for (i += 2; i < L.length && L[i].includes('|') && L[i].trim(); i++) h += '<tr>' + cells(L[i]).map(c => '<td>' + inline(c, src) + '</td>').join('') + '</tr>';
      h += '</tbody></table></div>'; continue;
    }
    if (/^\s{0,3}>/.test(l)) { const q = []; for (; i < L.length && /^\s{0,3}>/.test(L[i]); i++) q.push(L[i].replace(/^\s{0,3}>\s?/, '')); h += '<blockquote>' + blocks(q, src, deep + 1) + '</blockquote>'; continue; }
    if ((m = l.match(LI))) {
      const base = m[1].length, num = /\d/.test(m[2]), tag = num ? 'ol' : 'ul';
      h += '<' + tag + (num && parseInt(m[2]) !== 1 ? ' start="' + parseInt(m[2]) + '"' : '') + '>';
      while (i < L.length && (m = L[i].match(LI)) && m[1].length <= base + 1 && /\d/.test(m[2]) === num) {
        const it = [m[3]], ind = m[1].length;
        for (i++; i < L.length; i++) {
          if (!L[i].trim()) { const nx = L.slice(i + 1).find(x => x.trim()); if (nx && /^\s*/.exec(nx)[0].length > ind + 1) { it.push(''); continue; } break; }
          const sp = /^\s*/.exec(L[i])[0].length;
          if (sp > ind + 1) it.push(L[i].slice(Math.min(sp, ind + m[2].length + 1)));
          else if (LI.test(L[i]) || FENCE.test(L[i]) || /^\s{0,3}(#{1,6}\s|>)/.test(L[i]) || HR.test(L[i])) break;
          else it.push(L[i]);
        }
        const solo = it.every(x => x.trim() && !LI.test(x) && !FENCE.test(x));
        h += '<li>' + (solo ? inline(it.join('\n'), src) : blocks(it, src, deep + 1)) + '</li>';
        let j = i; while (j < L.length && !L[j].trim()) j++;
        if (j < L.length && (m = L[j].match(LI)) && m[1].length <= base + 1) i = j;
      }
      h += '</' + tag + '>'; continue;
    }
    const p = [l]; for (i++; i < L.length && L[i].trim() && !FENCE.test(L[i]) && !LI.test(L[i]) && !HR.test(L[i]) && !/^\s{0,3}(#{1,6}\s|>)/.test(L[i]); i++) {
      if (L[i].includes('|') && i + 1 < L.length && L[i + 1].includes('-') && L[i + 1].includes('|') && SEP.test(L[i + 1])) break; p.push(L[i]);
    }
    h += '<p>' + inline(p.join('\n'), src) + '</p>';
  }
  return h;
}
const md = (t, src = []) => blocks(t.replace(/\r/g, '').split('\n'), src);

/* ---------- Mesajları çizme ---------- */
const plain = m => m.content.filter(b => b.type === 'text' && !b._file).map(b => b.text).join('');

function userHtml(m) {
  let t = '', f = '';
  for (const b of m.content) {
    if (b.type === 'image') f += '<img alt="Eklenen fotoğraf" src="data:' + esc(b.source.media_type) + ';base64,' + esc(b.source.data) + '">';
    else if (b.type === 'document' || b._file) f += '<span class="fchip">' + esc(b.title || b._file) + '</span>';
    else if (b.type === 'text') t += b.text;
  }
  return (f ? '<div class="thumbs">' + f + '</div>' : '') + '<div class="txt">' + esc(t) + '</div><div class="acts"><button data-act="copy">Kopyala</button><button data-act="edit">Düzenle</button></div>';
}
function botHtml(m, live) {
  const src = []; let text = '', think = '', searching = '';
  for (const b of m.content) {
    if (b.type === 'thinking') { if (b.thinking) think += (think ? '\n\n' : '') + b.thinking; }
    else if (b.type === 'server_tool_use') { searching = (b.input && b.input.query) || ''; if (text && !/\n\s*$/.test(text)) text += '\n\n'; }
    else if (b.type === 'text') {
      text += strip(b.text);
      for (const c of b.citations || []) {
        if (!c.url || !goodUrl(c.url)) continue;
        let n = src.findIndex(x => x.url === c.url); if (n < 0) n = src.push({ url: c.url, title: c.title || c.url }) - 1;
        if (!text.endsWith(C0 + n + C1)) text += C0 + n + C1;
      }
    }
  }
  const last = m.content[m.content.length - 1]; let h = '';
  if (think) h += '<details class="think"' + (m._open ? ' open' : '') + '><summary>Düşünme özeti</summary><div>' + esc(think) + '</div></details>';
  h += '<div class="md">' + md(text, src) + '</div>';
  if (live) {
    const t = last && last.type === 'server_tool_use' ? 'Webde arıyor' + (searching ? ': ' + searching : '') : !last || last.type !== 'text' || !last.text ? 'Düşünüyor' : '';
    if (t) h += '<div class="wait"><i></i><span>' + esc(t) + '</span></div>';
    return h;
  }
  if (src.length) h += '<div class="src">Kaynaklar<ol>' + src.map(x => '<li><a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + esc(x.title) + '</a></li>').join('') + '</ol></div>';
  if (m.stop === 'max_tokens') h += '<p class="note">Cevap uzunluk sınırına takıldı. “Devam et” yazarak sürdürebilirsin.</p>';
  if (m.stop === 'refusal') h += '<p class="note">Model bu isteği yanıtlamadı. İsteği farklı anlatmayı deneyebilirsin.</p>';
  if (m.stop === 'aborted') h += '<p class="note">Cevabı durdurdun.</p>';
  if (m.error) h += '<p class="note err">' + esc(m.error) + '</p>';
  h += '<div class="acts">' + (text ? '<button data-act="copy">Kopyala</button>' : '') + '<button data-act="retry">' + (m.error ? 'Tekrar dene' : 'Yeniden yaz') + '</button><span class="num">' + esc(m.mname || '') + (m.cost != null ? ' · ' + money(m.cost) : '') + '</span></div>';
  return h;
}
function drawMsg(m) {
  const d = document.createElement('article'); d.className = 'msg ' + (m.role === 'user' ? 'me' : 'ai'); d.dataset.id = m.id;
  d.innerHTML = m.role === 'user' ? userHtml(m) : botHtml(m, job && job.msg === m);
  return d;
}
function draw() {
  const box = $('#msgs'); box.textContent = '';
  if (!cur || !cur.messages.length) box.innerHTML = '<div class="empty"><svg class="logo big"><use href="#i-logo"/></svg><h2>Ne üzerinde çalışalım?</h2><p>Soru sor, metin yazdır, fotoğraf ya da PDF ekleyip anlattır. Güncel bilgi gerekiyorsa Web düğmesini aç.</p></div>';
  else for (const m of cur.messages) box.append(drawMsg(m));
  $('#title').textContent = cur ? cur.title : 'Yeni sohbet';
  const c = cur ? cur.messages.reduce((a, m) => a + (m.cost || 0), 0) + (cur.extra || 0) : 0;
  $('#chatcost').textContent = c ? money(c) : '';
  drawList(); paintTools();
}
function drawList() {
  const q = $('#q').value.trim().toLocaleLowerCase('tr'), box = $('#list'); box.textContent = '';
  const hit = chats.filter(c => !q || c.title.toLocaleLowerCase('tr').includes(q) || c.messages.some(m => plain(m).toLocaleLowerCase('tr').includes(q)));
  if (!hit.length) { const p = document.createElement('p'); p.textContent = q ? 'Eşleşen sohbet yok.' : 'Sohbetlerin burada listelenir.'; box.append(p); return; }
  const day = new Date(); day.setHours(0, 0, 0, 0); let last = '';
  for (const c of hit) {
    const g = c.updated >= +day ? 'Bugün' : c.updated >= +day - 6048e5 ? 'Son 7 gün' : 'Daha eski';
    if (g !== last) { const h = document.createElement('h3'); h.textContent = last = g; box.append(h); }
    const d = document.createElement('div'); d.className = 'item' + (cur && cur.id === c.id ? ' on' : ''); d.dataset.chat = c.id;
    d.innerHTML = '<button class="open" data-act="open">' + esc(c.title) + '</button><button class="icon" data-act="chatmenu" aria-label="Sohbet seçenekleri"><svg><use href="#i-dots"/></svg></button>';
    box.append(d);
  }
}
function paintTools() {
  const m = modelNow(); $('#mname').textContent = short(m);
  const w = $('#web'); w.setAttribute('aria-pressed', String(get('web', false) && m.web)); w.disabled = !m.web;
  const s = $('#send'), run = !!job; s.innerHTML = '<svg><use href="#i-' + (run ? 'stop' : 'send') + '"/></svg>';
  s.setAttribute('aria-label', run ? 'Durdur' : 'Gönder'); s.disabled = !run && !$('#input').value.trim() && !pending.length;
}
const sc = $('#scroll');
const atEnd = () => sc.scrollHeight - sc.scrollTop - sc.clientHeight < 90;
const toEnd = () => { sc.scrollTop = sc.scrollHeight; };
sc.addEventListener('scroll', () => { $('#jump').hidden = atEnd(); }, { passive: true });

/* ---------- İsteği hazırlama ---------- */
function system() {
  const d = new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
  const own = get('sys', '').trim();
  return 'Bugünün tarihi: ' + d + '. Kullanıcının yazdığı dilde cevap ver. Cevapların telefon ve tablet ekranında okunuyor. Matematiği LaTeX yerine düz metin ve Unicode simgeleriyle yaz.' + (own ? '\n\nKullanıcının kişisel talimatı:\n' + own : '');
}
function forApi(msgs, web) {
  const out = [];
  for (const m of msgs) {
    let c = m.content.map(b => { const x = { ...b }; for (const k in x) if (k[0] === '_') delete x[k]; return x; });
    // Yarım kalan cevaplarda ve web kapalıyken eski arama kayıtları gönderilmez; yalnızca metin kalır.
    if (m.role === 'assistant' && (m.partial || (!web && c.some(b => b.type !== 'text' && !/thinking/.test(b.type))))) c = c.filter(b => b.type === 'text').map(b => ({ type: 'text', text: b.text }));
    c = c.filter(b => b.type !== 'text' || b.text.trim());
    if (c.length && c.every(b => /thinking/.test(b.type))) c = [];
    if (c.length) out.push({ role: m.role, content: c });
  }
  // Sohbet geçmişini önbelleğe al: sonraki mesajlarda geçmiş çok daha ucuza okunur.
  for (let i = out.length - 1; i >= 0; i--) if (out[i].role === 'user') { const c = out[i].content; c[c.length - 1] = { ...c[c.length - 1], cache_control: { type: 'ephemeral' } }; break; }
  return out;
}

async function streamOnce(body, msg, ctrl, paint) {
  const r = await fetch(API + '/messages', { method: 'POST', headers: headers(apiKey), body: JSON.stringify(body), signal: ctrl.signal });
  if (!r.ok) throw await apiError(r);
  const rd = r.body.getReader(), dec = new TextDecoder(), off = msg.content.length; let buf = '', done = false;
  const u = {}, merge = x => { for (const k in x || {}) if (x[k] != null) u[k] = x[k]; };
  let stop = null;
  const on = e => {
    const b = e.index != null ? msg.content[off + e.index] : null;
    if (e.type === 'message_start') merge(e.message.usage);
    else if (e.type === 'content_block_start') msg.content[off + e.index] = { ...e.content_block };
    else if (e.type === 'content_block_delta') {
      const d = e.delta;
      if (d.type === 'text_delta') b.text += d.text;
      else if (d.type === 'thinking_delta') b.thinking += d.thinking;
      else if (d.type === 'signature_delta') b.signature = (b.signature || '') + d.signature;
      else if (d.type === 'input_json_delta') b._json = (b._json || '') + d.partial_json;
      else if (d.type === 'citations_delta') (b.citations = b.citations || []).push(d.citation);
    } else if (e.type === 'content_block_stop') { if (b && b._json != null) { try { b.input = JSON.parse(b._json || '{}'); } catch { b.input = {}; } delete b._json; } }
    else if (e.type === 'message_delta') { stop = e.delta.stop_reason || stop; merge(e.usage); }
    else if (e.type === 'message_stop') done = true;
    else if (e.type === 'error') throw new ApiErr(explain(0, e.error.type, e.error.message));
    paint();
  };
  try {
    for (;;) {
      const x = await rd.read(); buf += x.done ? dec.decode() + '\n\n' : dec.decode(x.value, { stream: true });
      let n; while ((n = buf.search(/\r?\n\r?\n/)) >= 0) {
        const part = buf.slice(0, n); buf = buf.slice(n).replace(/^\r?\n\r?\n/, '');
        const data = part.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('');
        if (data) on(JSON.parse(data));
      }
      if (x.done) break;
    }
    if (!done) throw new Error('kesildi');
  } finally { const c = costOf(body.model, u); if (c != null) { msg.cost = (msg.cost || 0) + c; addSpend(c); } }
  return stop;
}

async function answer(chat) {
  const m = modelNow(), web = get('web', false) && m.web, eff = get('effort', '');
  const msg = { id: uid(), role: 'assistant', content: [], model: m.id, mname: short(m), ts: Date.now() };
  const hist = chat.messages.slice(); chat.messages.push(msg);
  const ctrl = new AbortController(); job = { ctrl, chat, msg };
  draw(); toEnd();
  let el = $('#msgs').lastElementChild, frame = 0;
  const paint = () => {
    if (frame) return;
    frame = setTimeout(() => {
      frame = 0; if (!job || job.msg !== msg || cur !== chat) return;
      el = $('#msgs').querySelector('[data-id="' + msg.id + '"]'); if (!el) return;
      const t = el.querySelector('.think'); if (t) msg._open = t.open;
      const stick = atEnd(); el.innerHTML = botHtml(msg, true); if (stick) toEnd();
    }, 60);
  };
  try {
    let stop;
    for (let n = 0; n < 6; n++) {
      const list = forApi(hist, web);
      if (msg.content.length) list.push({ role: 'assistant', content: forApi([{ ...msg }], web)[0].content });
      const body = { model: m.id, max_tokens: Math.min(m.max_tokens || 32000, 32000), stream: true, system: system(), messages: list };
      if (m.adaptive) body.thinking = { type: 'adaptive', display: 'summarized' };
      if (eff && m.effort.includes(eff)) body.output_config = { effort: eff };
      if (web) body.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }];
      stop = await streamOnce(body, msg, ctrl, paint);
      if (stop !== 'pause_turn') break;
    }
    msg.stop = stop;
  } catch (e) {
    msg.partial = true;
    if (ctrl.signal.aborted) msg.stop = 'aborted'; else msg.error = netMsg(e);
  }
  clearTimeout(frame); delete msg._open; job = null; chat.updated = Date.now();
  msg.content = msg.content.filter(Boolean); msg.content.forEach(b => delete b._json);
  if (chats.includes(chat)) { bump(chat); await save(chat); }
  if (cur === chat) { const s = atEnd(), y = sc.scrollTop; draw(); if (s) toEnd(); else sc.scrollTop = y; } else { drawList(); paintTools(); }
}
const bump = c => { chats = [c, ...chats.filter(x => x !== c)]; };

async function send() {
  if (job) { job.ctrl.abort(); return; }
  const text = $('#input').value.trim(); if (!text && !pending.length) return;
  if (!canSpend()) return;
  const content = [...pending]; if (text) content.push({ type: 'text', text });
  if (!cur) cur = { id: uid(), title: (text || 'Dosya hakkında').replace(/\s+/g, ' ').slice(0, 48), created: Date.now(), messages: [] };
  const chat = cur;
  chat.messages.push({ id: uid(), role: 'user', content, ts: Date.now() }); chat.updated = Date.now(); bump(chat);
  $('#input').value = ''; pending = []; drawFiles(); grow(); set('draft', '');
  save(chat); answer(chat);
}
function canSpend() {
  const lim = get('limit', 0); if (!lim || spent() < lim) return true;
  ask('Aylık sınırına ulaştın', 'Bu ay yaklaşık ' + money(spent()) + ' harcadın, sınırın ' + money(lim) + '. Devam etmek için sınırı yükseltmen gerekiyor.', 'Ayarları aç').then(y => y && openSettings());
  return false;
}
// Silinen cevapların ücreti sohbet toplamında kalsın
const cut = (chat, i) => { const gone = chat.messages.splice(i); chat.extra = (chat.extra || 0) + gone.reduce((a, m) => a + (m.cost || 0), 0); };

/* ---------- Dosyalar ---------- */
const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url; await im.decode();
    const k = Math.min(1, 1568 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', .86).split(',')[1];
  } finally { URL.revokeObjectURL(url); }
}
async function addFiles(list) {
  for (const f of list) {
    try {
      if (f.type.startsWith('image/')) pending.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await shrink(f) }, _name: f.name });
      else if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
        if (f.size > 15e6) { toast('PDF 15 MB\'tan küçük olmalı.'); continue; }
        pending.push({ type: 'document', title: f.name, source: { type: 'base64', media_type: 'application/pdf', data: await b64(f) } });
      } else {
        if (f.size > 1e6) { toast('Metin dosyası 1 MB\'tan küçük olmalı.'); continue; }
        const t = await f.text(); if (t.includes('\0')) { toast(f.name + ' okunamadı. Fotoğraf, PDF ya da metin dosyası ekle.'); continue; }
        pending.push({ type: 'text', text: 'Dosya: ' + f.name + '\n\n' + t, _file: f.name });
      }
    } catch { toast(f.name + ' açılamadı.'); }
  }
  drawFiles(); paintTools();
}
function drawFiles() {
  $('#files').innerHTML = pending.map((b, i) => '<span class="fchip">' + (b.type === 'image' ? '<img alt="" src="data:image/jpeg;base64,' + b.source.data + '">' : '') + esc(b.title || b._file || b._name || 'Fotoğraf') + '<button data-act="rmfile" data-i="' + i + '" aria-label="Dosyayı çıkar"><svg><use href="#i-x"/></svg></button></span>').join('');
}

/* ---------- Anahtar kasası ----------
   Anahtar, kilit şifresinden türetilen AES-256 anahtarıyla şifrelenip saklanır. Açık hali yalnızca
   uygulama açıkken bellekte durur; kilitlenince sayfa yeniden yüklenir ve bellekten silinir. */
let apiKey = '';
const ROUNDS = 600000, MINPIN = 6, AWAY = 5 * 60 * 1000;
const toB = a => btoa(String.fromCharCode(...new Uint8Array(a))), fromB = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function derive(pin, salt, n) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: n }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(key, pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const d = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await derive(pin, salt, ROUNDS), new TextEncoder().encode(key));
  set('vault', { n: ROUNDS, salt: toB(salt), iv: toB(iv), d: toB(d) }); set('tries', null);
  if (!get('vault', null)) throw new ApiErr('Anahtar bu cihaza kaydedilemedi.');
  localStorage.removeItem(LS + 'key'); // eski sürümün şifresiz kaydı
}
async function unseal(pin) {
  const v = get('vault', null);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB(v.iv) }, await derive(pin, fromB(v.salt), v.n), fromB(v.d)));
}
async function unlock() {
  const b = $('[data-act=unlock]'), err = $('#pinerr'), pin = $('#pin').value; if (!pin || b.disabled) return;
  const t = get('tries', null) || { n: 0, until: 0 }, left = Math.ceil((t.until - Date.now()) / 1000);
  if (left > 0) { err.textContent = 'Çok fazla yanlış deneme. ' + left + ' saniye sonra tekrar dene.'; return; }
  b.disabled = true; b.textContent = 'Açılıyor…'; err.textContent = '';
  try { apiKey = await unseal(pin); set('tries', null); $('#lock').hidden = true; await enter(); }
  catch {
    t.n++; if (t.n >= 5) t.until = Date.now() + Math.min(30 * 2 ** (t.n - 5), 900) * 1000; set('tries', t);
    err.textContent = 'Şifre yanlış.' + (t.n >= 5 ? ' Tekrar denemek için biraz beklemen gerekiyor.' : '');
  }
  $('#pin').value = ''; b.disabled = false; b.textContent = 'Aç';
}
async function lockNow() { if (job) { job.ctrl.abort(); await new Promise(r => setTimeout(r, 400)); } location.reload(); }
let awayAt = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) awayAt = Date.now(); else if (apiKey && awayAt && Date.now() - awayAt > AWAY) lockNow(); });
function openSetup() {
  $('#keep').hidden = !apiKey; $('#setcancel').hidden = !(apiKey && get('vault', null)); $('#keyerr').textContent = '';
  for (const i of ['#key', '#pin1', '#pin2']) $(i).value = ''; app.inert = true; $('#setup').hidden = false;
}

/* ---------- Yedek dosyasını ayıkla: yalnızca tanınan alanlar, beklenen türlerde alınır ---------- */
const str = (v, n = 4e6) => typeof v === 'string' ? v.slice(0, n) : '', num = v => Number.isFinite(v) && v >= 0 ? v : 0;
const isB64 = s => typeof s === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(s);
function cleanBlock(b) {
  if (!b || typeof b !== 'object') return null;
  const s = b.source || {};
  if (b.type === 'text' && typeof b.text === 'string') {
    const x = { type: 'text', text: b.text }; if (b._file) x._file = str(b._file, 200);
    if (Array.isArray(b.citations)) x.citations = b.citations.filter(c => c && typeof c === 'object' && typeof c.url === 'string' && goodUrl(c.url)).map(c => ({ ...c, title: str(c.title, 500) || c.url }));
    return x;
  }
  if (b.type === 'image' && /^image\/(jpeg|png|gif|webp)$/.test(s.media_type) && isB64(s.data)) return { type: 'image', source: { type: 'base64', media_type: s.media_type, data: s.data } };
  if (b.type === 'document' && isB64(s.data)) return { type: 'document', title: str(b.title, 200) || 'PDF', source: { type: 'base64', media_type: 'application/pdf', data: s.data } };
  if (b.type === 'thinking' && typeof b.signature === 'string') return { type: 'thinking', thinking: str(b.thinking), signature: b.signature };
  if (b.type === 'redacted_thinking' && typeof b.data === 'string') return { type: 'redacted_thinking', data: b.data };
  if (b.type === 'server_tool_use' && b.name === 'web_search' && typeof b.id === 'string') return { type: b.type, id: b.id, name: b.name, input: { query: str((b.input || {}).query, 2000) } };
  if (b.type === 'web_search_tool_result' && typeof b.tool_use_id === 'string' && b.content && typeof b.content === 'object') return { type: b.type, tool_use_id: b.tool_use_id, content: b.content };
  return null;
}
function cleanChat(c) {
  if (!c || typeof c.id !== 'string' || !Array.isArray(c.messages)) return null;
  const messages = [];
  for (const m of c.messages) {
    if (!m || !Array.isArray(m.content) || (m.role !== 'user' && m.role !== 'assistant')) continue;
    const content = m.content.map(cleanBlock).filter(Boolean); if (!content.length && !m.error) continue;
    const x = { id: uid(), role: m.role, content, ts: num(m.ts) };
    if (m.role === 'assistant') { x.mname = str(m.mname, 60); x.cost = num(m.cost); if (m.stop) x.stop = str(m.stop, 40); if (m.error) x.error = str(m.error, 500); if (m.partial || content.length !== m.content.length) x.partial = true; }
    messages.push(x);
  }
  return messages.length ? { id: str(c.id, 60), title: str(c.title, 80) || 'Sohbet', updated: Math.min(num(c.updated), Date.now()), extra: num(c.extra), messages } : null;
}

/* ---------- Pencereler ---------- */
let tt; function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('on'), 3200); }
function ask(title, text, ok) {
  return new Promise(res => {
    const d = $('#d-ask'); $('#da-t').textContent = title; $('#da-p').textContent = text; $('#da-ok').textContent = ok;
    let v = false; const click = e => { const b = e.target.closest('[data-ask]'); if (b) { v = b.dataset.ask === '1'; d.close(); } };
    d.addEventListener('click', click); d.addEventListener('close', () => { d.removeEventListener('click', click); res(v); }, { once: true }); d.showModal();
  });
}
function openModels() {
  const now = modelNow(), seen = new Set(), top = [], rest = [];
  for (const m of models) { const l = lineOf(m.id); if (l && l !== 'mythos' && !seen.has(l)) { seen.add(l); top.push(m); } else rest.push(m); }
  const order = ['fable', 'opus', 'sonnet', 'haiku']; top.sort((a, b) => order.indexOf(lineOf(a.id)) - order.indexOf(lineOf(b.id)));
  const row = m => { const p = priceOf(m.id); return '<button class="mod" data-act="pick" data-id="' + esc(m.id) + '" aria-pressed="' + (m.id === now.id) + '"><i></i><span><b>' + esc(short(m)) + '</b><em>' + esc(LINES[lineOf(m.id)] || '') + '</em></span><span class="num">' + (p ? '$' + String(p[0]).replace('.', ',') + ' / $' + String(p[3]).replace('.', ',') : '') + '</span></button>'; };
  $('#models').innerHTML = top.map(row).join('') + (rest.length ? '<details' + (rest.includes(now) ? ' open' : '') + '><summary>Diğer modeller (' + rest.length + ')</summary>' + rest.map(row).join('') + '</details>' : '');
  const e = get('effort', ''), has = now.effort; $('#effort').innerHTML = [['', 'Varsayılan'], ...has.map(k => [k, EFF[k]])].map(([k, t]) => '<button data-act="effort" data-v="' + k + '" aria-pressed="' + ((has.includes(e) ? e : '') === k) + '">' + t + '</button>').join('');
  const d = $('#d-models'); if (!d.open) d.showModal();
}
function openSettings() {
  paintSpend(); $('#limit').value = get('limit', 0) ? String(get('limit', 0)).replace('.', ',') : ''; $('#sys').value = get('sys', '');
  $('#keymask').textContent = 'API anahtarın bu cihazda şifreli duruyor ve hiçbir ekranda gösterilmiyor. 5 dakika arka planda kalınca uygulama kendini kilitler.'; look(); closeSide(); $('#d-settings').showModal();
}
function look() {
  const z = get('size', 'm');
  document.documentElement.dataset.size = z;
  document.querySelectorAll('#size button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === z)));
}
$('#size').addEventListener('click', e => { if (e.target.dataset.v) { set('size', e.target.dataset.v); look(); } });
$('#sys').addEventListener('input', e => set('sys', e.target.value));
$('#limit').addEventListener('change', e => {
  const v = parseFloat(e.target.value.replace(',', '.'));
  if (e.target.value.trim() && !(v > 0)) { toast('Sınır için 5 ya da 2,5 gibi bir sayı yaz.'); return; }
  set('limit', v > 0 ? v : 0); toast(v > 0 ? 'Aylık sınır: ' + money(v) : 'Aylık sınır kaldırıldı.');
});
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));

const wide = matchMedia('(min-width:820px)'), app = $('#app');
const closeSide = () => app.classList.remove('side');
async function copy(t) { try { await navigator.clipboard.writeText(t); toast('Kopyalandı'); } catch { toast('Kopyalanamadı. Metni basılı tutarak seç.'); } }

async function saveKey() {
  const k = $('#key').value.trim() || apiKey, pin = $('#pin1').value, b = $('[data-act=savekey]'), err = $('#keyerr'); err.textContent = '';
  if (!/^sk-ant-/.test(k)) { err.textContent = 'Anahtar sk-ant- ile başlamalı.'; return; }
  if (pin.length < MINPIN) { err.textContent = 'Kilit şifresi en az ' + MINPIN + ' karakter olmalı.'; return; }
  if (/^(.)\1+$/.test(pin) || '01234567890123456789'.includes(pin) || '98765432109876543210'.includes(pin)) { err.textContent = 'Bu şifre çok kolay tahmin edilir. Başka bir şifre seç.'; return; }
  if (pin !== $('#pin2').value) { err.textContent = 'İki şifre birbirini tutmuyor.'; return; }
  b.disabled = true; b.textContent = 'Bağlanıyor…';
  try { const first = !apiKey || !get('vault', null); await loadModels(k); await seal(k, pin); apiKey = k; for (const i of ['#key', '#pin1', '#pin2']) $(i).value = ''; $('#setup').hidden = true; app.inert = false; if (first) await enter(); toast('Bağlandı'); if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); }
  catch (e) { err.textContent = netMsg(e); }
  b.disabled = false; b.textContent = 'Bağlan';
}
async function exportAll() {
  const name = 'keys-yedek-' + new Date().toISOString().slice(0, 10) + '.json';
  const f = new File([JSON.stringify({ app: 'keys', v: 1, sys: get('sys', ''), chats })], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [f] }) && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function importAll(f) {
  try {
    const j = JSON.parse(await f.text()); if (!['keys', 'fener'].includes(j.app) || !Array.isArray(j.chats)) throw 0;
    const ok = j.chats.map(cleanChat).filter(Boolean);
    let n = 0; for (const c of ok) { const old = chats.find(x => x.id === c.id); if (old && old.updated >= c.updated) continue; if (old) chats.splice(chats.indexOf(old), 1); chats.push(c); await save(c); n++; }
    if (typeof j.sys === 'string' && j.sys && !get('sys', '')) set('sys', str(j.sys, 20000));
    chats.sort((a, b) => b.updated - a.updated); if (cur) cur = chats.find(c => c.id === cur.id) || null; draw(); $('#d-settings').close(); toast(n + ' sohbet yüklendi');
  } catch { toast('Bu dosya bir Keys yedeği değil.'); }
}

/* ---------- Düğmeler ---------- */
async function wipeAll() {
  if (job) job.ctrl.abort(); chats = []; cur = null; await tx('readwrite', s => s.clear());
  Object.keys(localStorage).filter(k => k.startsWith(LS)).forEach(k => localStorage.removeItem(k)); location.reload();
}
let menuChat = null;
const actions = {
  'toggle-side'() { wide.matches ? (app.classList.toggle('noside'), set('noside', app.classList.contains('noside'))) : app.classList.add('side'); },
  'close-side': closeSide,
  new() { cur = null; closeSide(); draw(); if (matchMedia('(pointer:fine)').matches) $('#input').focus(); },
  open(b) { cur = chats.find(c => c.id === b.closest('.item').dataset.chat); closeSide(); draw(); toEnd(); },
  chatmenu(b) { menuChat = chats.find(c => c.id === b.closest('.item').dataset.chat); $('#cname').value = menuChat.title; $('#d-chat').showModal(); },
  rename() { const v = $('#cname').value.trim(); if (v) { menuChat.title = v; save(menuChat); } $('#d-chat').close(); draw(); },
  async delchat() {
    $('#d-chat').close(); const c = menuChat;
    if (!await ask('Sohbet silinsin mi?', '“' + c.title + '” bu cihazdan kalıcı olarak silinir.', 'Sil')) return;
    if (job && job.chat === c) job.ctrl.abort(); chats = chats.filter(x => x !== c); if (cur === c) cur = null; await tx('readwrite', s => s.delete(c.id)); draw();
  },
  settings: openSettings, models: openModels, send, jump: toEnd, savekey: saveKey, export: exportAll,
  close(b) { b.closest('dialog').close(); },
  pick(b) { set('model', b.dataset.id); paintTools(); openModels(); },
  effort(b) { set('effort', b.dataset.v); openModels(); },
  web() { const v = !get('web', false); set('web', v); paintTools(); toast(v ? 'Web araması açık. Her arama yaklaşık 1 sent.' : 'Web araması kapalı'); },
  attach() { $('#file').click(); }, import() { $('#bak').click(); },
  rmfile(b) { pending.splice(+b.dataset.i, 1); drawFiles(); paintTools(); },
  copycode(b) { copy(b.closest('.cb').querySelector('code').textContent); },
  copy(b) { const m = cur.messages.find(x => x.id === b.closest('.msg').dataset.id); copy(plain(m)); },
  retry(b) {
    if (job) { toast('Önce süren cevabın bitmesini bekle.'); return; } if (!canSpend()) return;
    const i = cur.messages.findIndex(x => x.id === b.closest('.msg').dataset.id);
    const go = () => { cut(cur, i); answer(cur); };
    if (i < cur.messages.length - 1) ask('Buradan yeniden yazılsın mı?', 'Bu cevap ve sonrasındaki mesajlar silinir.', 'Yeniden yaz').then(y => y && go()); else go();
  },
  async edit(b) {
    if (job) { toast('Önce süren cevabın bitmesini bekle.'); return; }
    const i = cur.messages.findIndex(x => x.id === b.closest('.msg').dataset.id), m = cur.messages[i];
    if (!await ask('Mesaj düzenlensin mi?', 'Mesaj yazma alanına taşınır. Bu mesaj ve sonrası sohbetten silinir.', 'Düzenle')) return;
    $('#input').value = plain(m); pending = m.content.filter(x => x.type !== 'text' || x._file); cut(cur, i); save(cur); drawFiles(); draw(); grow(); $('#input').focus();
  },
  changekey() { $('#d-settings').close(); openSetup(); },
  setcancel() { $('#setup').hidden = true; app.inert = false; },
  unlock, locknow: lockNow,
  async forgot() {
    if (await ask('Şifre geri getirilemez', 'Devam edersen API anahtarı, ayarlar ve bütün sohbetler bu cihazdan silinir. Sonra anahtarını yeniden girersin.', 'Hepsini sil')) wipeAll();
  },
  async wipe() {
    $('#d-settings').close(); if (!await ask('Her şey silinsin mi?', 'API anahtarı, ayarlar ve bütün sohbetler bu cihazdan silinir. Geri alınamaz.', 'Hepsini sil')) return;
    wipeAll();
  }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && actions[b.dataset.act]) actions[b.dataset.act](b); });
$('#file').addEventListener('change', e => { addFiles([...e.target.files]); e.target.value = ''; });
$('#bak').addEventListener('change', e => { if (e.target.files[0]) importAll(e.target.files[0]); e.target.value = ''; });
$('#q').addEventListener('input', drawList);
$('#pin2').addEventListener('keydown', e => { if (e.key === 'Enter') saveKey(); });
$('#pin').addEventListener('keydown', e => { if (e.key === 'Enter') unlock(); });

const input = $('#input');
function grow() { input.style.height = 'auto'; input.style.height = input.scrollHeight + 'px'; paintTools(); }
input.addEventListener('input', () => { grow(); set('draft', input.value); });
// Dokunmatik klavyede Enter yeni satırdır; bilgisayarda ya da Ctrl ile gönderir.
input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && !e.shiftKey && (e.ctrlKey || e.metaKey || matchMedia('(pointer:fine)').matches)) { e.preventDefault(); if (!job) send(); } });
input.addEventListener('paste', e => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); addFiles(f); } });

/* Ekran klavyesi açılınca yazma alanı klavyenin üstünde kalsın (özellikle iPhone) */
const vv = window.visualViewport;
if (vv) {
  const fit = () => {
    if (vv.scale > 1.01) return; const open = window.innerHeight - vv.height > 120, stick = atEnd();
    app.classList.toggle('kb', open); document.documentElement.style.setProperty('--vh', vv.height + 'px'); document.documentElement.style.setProperty('--vt', vv.offsetTop + 'px');
    if (stick) toEnd();
  };
  vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
}

/* ---------- Başlat ---------- */
// Kilit açılmadan sohbetler ekrana yüklenmez.
async function enter() {
  try { chats = (await tx('readonly', s => s.getAll())).sort((a, b) => b.updated - a.updated); } catch { }
  app.inert = false; input.value = get('draft', ''); draw(); grow(); loadModels(apiKey).catch(() => { });
}
(async () => {
  look(); paintSpend(); if (get('noside', false)) app.classList.add('noside'); app.inert = true;
  try { db = await openDb(); } catch { toast('Bu tarayıcı sohbetleri saklayamıyor. Gizli sekmede olabilirsin.'); }
  draw();
  if (get('vault', null)) $('#lock').hidden = false;
  else { apiKey = get('key', ''); openSetup(); } // eski sürümden gelen anahtar varsa yalnızca şifre belirlenir
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
