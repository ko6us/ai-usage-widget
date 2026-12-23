// Scriptable: run once in the app to enter the key, then add a medium or large widget.
// Top: AI quota from the existing ai-usage-widget (its saved key is reused).
// Below: a section for urgent repositories (iOS widgets cannot be swiped, so its cards
// take turns, one step per refresh), then the busiest of the rest.
// Widget parameter, for swiping through a Smart Stack: 要対応, 要対応2, 活発, 活発2 ... Tapping opens the full list.
const REPO_KEY = 'ai-dashboard-reader', USAGE_KEY = 'ai-usage-widget-reader';
const REPO_URL = 'https://ai-dashboard.mq-gauss.workers.dev/v1/repos';
const USAGE_URL = 'https://ai-usage-widget.mq-gauss.workers.dev/v1/usage';
const AI = {claude:['Claude', '#db9878'], codex:['Codex', '#78c6e0'], antigravity:['Antigravity', '#9fd38a'],
  copilot:['Copilot', '#a99cf0'], jules:['Jules', '#e58ab4']};
const BG = new Color('#141c1b'), INK = new Color('#f1f5f3'), SUB = new Color('#a6b2ad'), PANEL = new Color('#22302d'), URGENT = new Color('#3d2627'), PULSE = new Color('#8fd3c4'), FLAT = new Color('#4a5a55');
const LEVEL = {high:new Color('#ff7b72'), mid:new Color('#e8bd76'), none:SUB};
const fm = FileManager.local();
const now = Date.now() / 1000;

async function askKey() {
  const a = new Alert();
  a.title = 'AI Dashboard 初期設定';
  a.message = 'PCの .local/reader-key.txt にある43文字の読み取りキーを入力してください。';
  a.addSecureTextField('読み取りキー'); a.addAction('保存'); a.addCancelAction('キャンセル');
  if (await a.presentAlert() === -1) return;
  const value = a.textFieldValue(0).trim();
  if (/^[A-Za-z0-9_-]{43}$/.test(value)) { Keychain.set(REPO_KEY, value); return; }
  const bad = new Alert();
  bad.title = 'キーの形式が違います'; bad.message = '43文字のキーだけを貼り付けてください。'; bad.addAction('閉じる');
  await bad.presentAlert();
}

// Returns {data, error}; falls back to the last good copy with the error kept.
async function get(url, keyName, cacheName, valid) {
  const cache = fm.joinPath(fm.documentsDirectory(), cacheName);
  let error = '';
  if (!Keychain.contains(keyName)) error = 'キー未設定';
  else try {
    const req = new Request(url);
    req.timeoutInterval = 20;
    req.headers = {Authorization:'Bearer ' + Keychain.get(keyName).trim(), 'User-Agent':'ai-dashboard/1.0', Accept:'application/json'};
    const raw = await req.loadString(), status = Number(req.response?.statusCode || 0);
    if (status === 200) {
      const data = JSON.parse(raw);
      if (valid(data)) { try { fm.writeString(cache, raw); } catch {} return {data, error:''}; }
      error = 'データ形式エラー';
    } else error = status === 401 ? 'キー不一致' : status === 404 ? 'データ未着' : `HTTP ${status}`;
  } catch { error = '通信エラー'; }
  try { if (fm.fileExists(cache)) return {data:JSON.parse(fm.readString(cache)), error}; } catch {}
  return {data:null, error};
}

function ago(at) {
  if (!at) return '—';
  const m = Math.max(0, Math.floor((now - at) / 60));
  return m < 60 ? `${m}分前` : m < 1440 ? `${Math.floor(m / 60)}時間前` : `${Math.floor(m / 1440)}日前`;
}
function label(stack, value, size, color, bold) {
  const t = stack.addText(String(value));
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = color; t.lineLimit = 1;
  return t;
}
// The tightest window decides whether that AI can take on work now.
function remaining(service) {
  const w = (service?.windows || []).filter(x => x.id !== 'iguana_necktie');
  return w.length ? Math.round(Math.max(0, 100 - Math.max(...w.map(x => x.usedPercent)))) : null;
}

function quotaRow(w, usage) {
  const row = w.addStack();
  row.centerAlignContent();
  const names = ['claude', 'codex', 'antigravity'].filter(n => usage.data?.services?.[n]);
  if (!names.length) { label(row, `AI残量: ${usage.error || '取得待ち'}`, 11, SUB); return; }
  names.forEach((name, i) => {
    if (i) row.addSpacer();
    const s = usage.data.services[name], left = remaining(s);
    const stale = usage.error || s.status !== 'ok' || !s.fetchedAt || now - s.fetchedAt > 1200;
    label(row, AI[name][0], 11, new Color(AI[name][1]), true);
    row.addSpacer(4);
    label(row, left === null ? '—' : `残${left}%`, 14, stale ? SUB : INK, true);
    if (stale) { row.addSpacer(2); label(row, '古', 9, LEVEL.mid); }
  });
}

// Shape as well as colour tells the levels apart; the header doubles as the legend.
const MARK = {high:'● ', mid:'▲ ', none:'● '};
const GOOD = new Color('#4cc764');

// What was done last. Dated when newer activity has no commit yet.
function work(r) {
  if (!r.summary) return '';
  const d = new Date(r.summaryAt * 1000);
  return (r.lastActivity - r.summaryAt > 86400 ? `${d.getMonth() + 1}/${d.getDate()} ` : '') + r.summary;
}

// Reasons cut down to what fits half a widget; the full text is one tap away.
function brief(reason) {
  return reason.replace(/（.*?）/g, '').replace(/^.*に未push/, '未push').replace(/のまま.*停止$/, '')
    .replace(/^未コミットが/, '未コミット').replace(/^(\d+か所)のコピーに.*/, '$1に変更')
    .replace(/^PRが(\d+件).*/, 'PR $1').replace(/^GitHubに保存先.*/, '保存先なし').replace(/^状態を読み取れない.*/, '読み取り不可');
}

// Daily activity, oldest to today: one spike per active day, flat when idle. The height
// scale is the same for every repository and matches the PC page.
function pulse(box, days, height) {
  const total = days.reduce((a, b) => a + b, 0), W = 88, step = W / days.length, base = height - 1.5;
  const ctx = new DrawContext(), path = new Path();
  ctx.size = new Size(W, height); ctx.opaque = false; ctx.respectScreenScale = true;
  path.move(new Point(0, base));
  days.forEach((n, i) => {
    const x = i * step;
    if (n) {
      path.addLine(new Point(x + step * 0.1, base));
      path.addLine(new Point(x + step / 2, base - (height - 3) * Math.min(1, Math.sqrt(n / 9))));
      path.addLine(new Point(x + step * 0.9, base));
    }
    path.addLine(new Point(x + step, base));
  });
  ctx.addPath(path); ctx.setStrokeColor(total ? PULSE : FLAT); ctx.setLineWidth(1.2); ctx.strokePath();
  const row = box.addStack();
  row.centerAlignContent();
  const image = row.addImage(ctx.getImage());
  image.imageSize = new Size(W, height);
  row.addSpacer();
  label(row, total ? `${total}回` : '動きなし', 8, SUB);
}

// One repository: name / latest work / reason, AI and age.
function panel(row, r, compact, wave) {
  const size = 10, urgent = r?.level === 'high';
  const box = row.addStack();
  box.layoutVertically();
  const pad = wave || urgent ? 4 : 6;
  if (compact) box.setPadding(pad, 8, pad, 8); else box.setPadding(6, 9, 6, 9);
  box.cornerRadius = 8;
  if (!r) { box.addStack().addSpacer(); return; }  // keeps an odd last panel at half width
  box.backgroundColor = urgent ? URGENT : PANEL;
  const top = box.addStack();
  const fine = r.level === 'none';
  label(top, MARK[r.level].trim(), size + 2, fine ? GOOD : LEVEL[r.level], true);
  top.addSpacer(3);
  label(top, r.name, size + 2, fine ? INK : LEVEL[r.level], true).minimumScaleFactor = 0.75;
  top.addSpacer();
  label(box, work(r) || '作業の記録なし', size, INK);
  if (wave && r.activity?.length) pulse(box, r.activity, compact ? 10 : 14);
  const foot = box.addStack();
  label(foot, r.reasons.length ? brief(r.reasons[0]) : '問題なし', size, LEVEL[r.level]).minimumScaleFactor = 0.8;
  foot.addSpacer();
  if (r.ai) { label(foot, AI[r.ai][0], size, new Color(AI[r.ai][1])).minimumScaleFactor = 0.8; foot.addSpacer(3); }
  label(foot, ago(r.lastActivity).replace('前', ''), size, SUB);
}

// The cards whose turn it is. The last page wraps round, so no slot stays empty.
function turn(items, size, page) {
  if (items.length <= size) return {cards:items, note:''};
  const pages = Math.ceil(items.length / size), n = page % pages;
  return {cards:Array.from({length:size}, (_, i) => items[(n * size + i) % items.length]), note:`（${n + 1}/${pages}）`};
}

// Moves one page per refresh instead of by the clock: iOS decides when a widget
// refreshes, and an hourly refresh would land on the same page every time.
// Two draws within a minute count as one, as iOS may draw a widget twice.
function nextPage(size) {
  const path = fm.joinPath(fm.documentsDirectory(), 'ai-dashboard-turns.json');
  let turns = {};
  try { turns = JSON.parse(fm.readString(path)) || {}; } catch {}
  const last = turns[size];
  if (!Number.isInteger(last?.page)) turns[size] = {page:0, at:now};
  else if (Math.abs(now - last.at) >= 60) turns[size] = {page:(last.page + 1) % 1000000, at:now};
  if (config.runsInWidget) try { fm.writeString(path, JSON.stringify(turns)); } catch {}
  return turns[size].page;
}

function buildWidget(repos, usage) {
  const compact = config.widgetFamily === 'medium', gap = compact ? 4 : 6;
  const w = new ListWidget();
  w.backgroundColor = BG;
  if (compact) w.setPadding(9, 12, 7, 12); else w.setPadding(14, 12, 12, 12);
  w.url = URLScheme.forRunningScript();
  w.refreshAfterDate = new Date(Date.now() + 15 * 60000);
  const list = repos.data?.repos || [], urgent = list.filter(r => r.level === 'high'), rest = list.filter(r => r.level !== 'high');
  const at = repos.data?.generatedAt, old = repos.error || !at || now - at > 3600 || repos.data.staleSources.length;
  const state = `${old ? '⚠ ' : ''}${repos.error ? repos.error + ' ' : ''}${ago(at)}`;
  const only = String(args.widgetParameter || '').trim().match(/^(要対応|活発)\s*(\d*)$/);
  const all = compact ? 4 : 8, half = compact ? 2 : 4;
  let top = {cards:[], note:''}, below;
  if (only) {
    const page = Math.max(0, Number(only[2] || 1) - 1), from = only[1] === '要対応' ? urgent : rest;
    const cards = from.slice(page * all, page * all + all);
    if (only[1] === '要対応') { top = {cards, note:page ? `（${page + 1}枚目）` : ''}; below = []; } else below = cards;
  } else {
    top = turn(urgent, half, nextPage(compact ? 'medium' : 'large'));
    below = rest.slice(0, all - Math.ceil(top.cards.length / 2) * 2);
  }
  quotaRow(w, usage);
  const heading = !compact || top.cards.length > 0 || only?.[1] === '要対応' || !!old;
  if (heading) {
    w.addSpacer(compact ? 2 : 8);
    const head = w.addStack(), size = compact ? 9 : 13;
    head.centerAlignContent();
    if (!only || only[1] === '要対応') label(head, `${MARK.high}要対応 ${urgent.length}${top.note}`, size, urgent.length ? LEVEL.high : SUB, true);
    if (!compact) { head.addSpacer(8); label(head, `${MARK.mid}注意 ${list.filter(r => r.level === 'mid').length}`, size, LEVEL.mid, true); }
    head.addSpacer();
    if (!compact || old) label(head, state, compact ? 9 : 10, old ? LEVEL.mid : SUB);
  }
  // Urgent cards skip the waveform. Elsewhere it needs the height of a normal medium widget.
  const wave = !compact || (Device.screenSize().height >= 750 && !(heading && !top.cards.length));
  const draw = (cards, waves) => {
    for (let i = 0; i < cards.length; i += 2) {
      w.addSpacer(i || !heading ? gap : 3);
      const row = w.addStack();
      panel(row, cards[i], compact, waves);
      row.addSpacer(gap);
      panel(row, cards[i + 1], compact, waves);
    }
  };
  draw(top.cards, false);
  if (top.cards.length && below.length) w.addSpacer(1);
  draw(below, wave);
  if (repos.data && !top.cards.length && !below.length) { w.addSpacer(gap); label(w, only ? '表示するレポはありません' : 'レポがありません', 12, INK); }
  w.addSpacer();
  return w;
}

// Full-screen page opened by a tap: urgent cards slide sideways, the rest scroll down.
// Data goes in as text only; commit subjects and titles may contain anything.
function pageHtml(repos, usage) {
  const names = ['claude', 'codex', 'antigravity'].filter(n => usage.data?.services?.[n]);
  const view = {
    quota:names.map(n => ({name:AI[n][0], color:AI[n][1], left:remaining(usage.data.services[n])})),
    state:`${repos.error ? '⚠ ' + repos.error + ' · ' : ''}${ago(repos.data.generatedAt)}に更新`,
    repos:repos.data.repos.map(r => ({name:r.name, owner:r.owner, level:r.level, work:work(r), reasons:r.reasons, activity:r.activity || [],
      ai:r.ai ? AI[r.ai] : null, ago:ago(r.lastActivity),
      facts:[['未コミット', r.dirty], ['未push', r.unpushed], ['PR', r.prs], ['Issue', r.issues]].filter(x => x[1]).map(x => x.join(' ')).join('　')})),
  };
  return `<!DOCTYPE html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<style>
*{box-sizing:border-box}body{margin:0;padding:18px 0 40px;background:#141c1b;color:#f1f5f3;font:15px/1.45 -apple-system,system-ui,sans-serif}
.quota,.state,h2,.list{padding:0 16px}.quota{display:flex;justify-content:space-between;gap:8px;font-size:14px}.quota b{font-size:18px;margin-left:5px;color:#f1f5f3}
.state{color:#a6b2ad;font-size:12px;margin-top:4px}h2{font-size:16px;margin:20px 0 8px}h2.high{color:#ff7b72}
.strip{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding:0 16px;padding:0 16px 6px;-webkit-overflow-scrolling:touch}
.strip .card{flex:0 0 80%;scroll-snap-align:start;background:#3d2627}.list{display:grid;gap:10px}
.card{background:#22302d;border-radius:12px;padding:12px 14px;min-width:0}.top,.foot{display:flex;justify-content:space-between;gap:8px;align-items:center}
.name{font-weight:700;font-size:16px;overflow-wrap:anywhere}.mark{margin-right:5px}.sub{color:#a6b2ad;font-size:12px;white-space:nowrap}
.high .mark,.high .why{color:#ff7b72}.mid .mark,.mid .why{color:#e8bd76}.none .mark{color:#4cc764}.why{font-size:13px;margin-top:4px}
.foot{margin-top:6px}.foot .sub:first-child{white-space:normal;min-width:0}.strip::-webkit-scrollbar{display:none}
.wave{display:flex;align-items:center;gap:8px;margin:6px 0}svg{flex:1;min-width:0;height:28px}path{fill:none;stroke:#8fd3c4;stroke-width:1.6;vector-effect:non-scaling-stroke}
</style><body><script>
const V=${JSON.stringify(view).replace(/</g, '\\u003c')};
const el=(t,c,...k)=>{const n=document.createElement(t);if(c)n.className=c;n.append(...k);return n};
function wave(days){const W=10,B=26,t=days.reduce((a,b)=>a+b,0),S='http://www.w3.org/2000/svg',s=document.createElementNS(S,'svg'),p=document.createElementNS(S,'path');
s.setAttribute('viewBox','0 0 '+days.length*W+' 28');s.setAttribute('preserveAspectRatio','none');
p.setAttribute('d','M0 '+B+days.map((n,i)=>(n?'L'+(i*W+1)+' '+B+'L'+(i*W+5)+' '+(B-24*Math.min(1,Math.sqrt(n/9)))+'L'+(i*W+9)+' '+B:'')+'L'+(i+1)*W+' '+B).join(''));
if(!t)p.style.stroke='#4a5a55';s.append(p);return el('div','wave',s,el('span','sub',t?t+'回':'動きなし'))}
function card(r){const ai=el('span','sub');if(r.ai){ai.textContent=r.ai[0];ai.style.color=r.ai[1]}
return el('div','card '+r.level,el('div','top',el('div','name',el('span','mark',{high:'●',mid:'▲',none:'●'}[r.level]),r.name),el('span','sub',r.ago)),el('div','sub',r.owner||'ローカルのみ'),
el('div','',r.work||'作業の記録なし'),r.activity.length?wave(r.activity):'',...(r.reasons.length?r.reasons:['問題なし']).map(x=>el('div','why',x)),el('div','foot',el('span','sub',r.facts),ai))}
const q=el('div','quota',...V.quota.map(x=>{const n=el('span','',x.name,el('b','','残'+(x.left===null?'—':x.left+'%')));n.style.color=x.color;return n}));
const hi=V.repos.filter(r=>r.level==='high'),lo=V.repos.filter(r=>r.level!=='high');
document.body.append(q,el('div','state',V.state));
if(hi.length)document.body.append(el('h2','high','● 要対応 '+hi.length),el('div','strip',...hi.map(card)));
document.body.append(el('h2','','活発順 '+lo.length),el('div','list',...lo.map(card)));
</script></body></html>`;
}

async function showAll(repos, usage) {
  const view = new WebView();
  await view.loadHTML(pageHtml(repos, usage));
  await view.present(true);
}

if (!config.runsInWidget && !Keychain.contains(REPO_KEY)) await askKey();
const [repos, usage] = await Promise.all([
  get(REPO_URL, REPO_KEY, 'ai-dashboard-cache.json', d => d.schemaVersion === 1 && Array.isArray(d.repos)),
  get(USAGE_URL, USAGE_KEY, 'ai-dashboard-usage-cache.json', d => d.schemaVersion === 1 && !!d.services),
]);
const widget = buildWidget(repos, usage);
Script.setWidget(widget);
if (!config.runsInWidget) {
  if (repos.error === 'キー不一致') { Keychain.remove(REPO_KEY); await askKey(); }
  if (repos.data) await showAll(repos, usage); else await widget.presentLarge();
}
Script.complete();
