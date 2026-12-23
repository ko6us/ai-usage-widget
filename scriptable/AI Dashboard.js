// Scriptable: run once in the app to enter the key, then add a medium or large widget.
// Top: AI quota from the existing ai-usage-widget (its saved key is reused).
// Below: a section for urgent repositories (iOS widgets cannot be swiped, so its cards
// take turns, one step per refresh), then the busiest of the rest.
// Widget parameter, for swiping through a Smart Stack: 要対応, 要対応2, 活発, 活発2 ... Tapping opens the full list,
// where the next step, state and memo of each repository can be edited. Reading them uses the
// reader key; saving asks once for a separate note key.
const REPO_KEY = 'ai-dashboard-reader', NOTE_KEY = 'ai-dashboard-note', USAGE_KEY = 'ai-usage-widget-reader';
const REPO_URL = 'https://ai-dashboard.mq-gauss.workers.dev/v1/repos';
const NOTE_URL = 'https://ai-dashboard.mq-gauss.workers.dev/v1/notes';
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

// What a note means today. Also runs inside the full-screen page, so it uses nothing from outside.
// On hold until its date, or finished: out of 要対応. On the date itself it comes back.
function noteInfo(n) {
  if (!n) return {shelved:false, tag:''};
  const d = new Date(), two = x => String(x).padStart(2, '0'), today = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const date = n.until ? `${+n.until.slice(5, 7)}/${+n.until.slice(8)}` : '';
  if (n.state === 'done') return {shelved:true, tag:'終了'};
  if (n.state === 'wait') return {shelved:false, tag:n.waiting ? `待ち: ${n.waiting}` : '待ち'};
  if (n.state !== 'hold') return {shelved:false, tag:''};
  return n.until && n.until <= today ? {shelved:false, tag:`保留の期限（${date}）が来ました`} : {shelved:true, tag:date ? `保留 ${date}まで` : '保留'};
}
// Activity on the days after the note was written, as on the PC page.
function movedSince(n, days, generatedAt) {
  if (!n || !(n.next || n.memo)) return '';
  const noon = at => new Date(at * 1000).setHours(12, 0, 0, 0), gone = Math.round((noon(generatedAt) - noon(n.updatedAt)) / 86400000);
  const total = gone > 0 ? days.slice(-gone).reduce((a, b) => a + b, 0) : 0;
  return total ? `メモの後に${total}回${gone > days.length ? '以上' : ''}動いています` : '';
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

// One repository: name / next step, or else latest work / reason, AI and age.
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
  const n = r.note, waiting = n?.state === 'wait' && n.waiting ? noteInfo(n).tag : '';
  label(box, n?.next ? `→ ${n.next}` : waiting || work(r) || '作業の記録なし', size, INK);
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
  w.url = `scriptable:///run/${encodeURIComponent(Script.name())}`;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60000);
  const every = repos.data?.repos || [], list = every.filter(r => !noteInfo(r.note).shelved), away = every.length - list.length;
  const urgent = list.filter(r => r.level === 'high'), rest = list.filter(r => r.level !== 'high');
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
  const heading = !compact || top.cards.length > 0 || only?.[1] === '要対応' || !!old || (away > 0 && !only);
  if (heading) {
    w.addSpacer(compact ? 2 : 8);
    const head = w.addStack(), size = compact ? 9 : 13;
    head.centerAlignContent();
    if (!only || only[1] === '要対応') label(head, `${MARK.high}要対応 ${urgent.length}${top.note}`, size, urgent.length ? LEVEL.high : SUB, true);
    if (!compact) { head.addSpacer(8); label(head, `${MARK.mid}注意 ${list.filter(r => r.level === 'mid').length}`, size, LEVEL.mid, true); }
    if (away && !only) { head.addSpacer(8); label(head, `保留・終了 ${away}`, size - 1, SUB); }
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

// Sends one edited note. The key never enters the page; it is asked for there and kept in the Keychain.
async function saveNote({key, note}) {
  if (key) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(key.trim())) return {error:'key', text:'キーの形式が違います。43文字だけを貼り付けてください'};
    Keychain.set(NOTE_KEY, key.trim());
  }
  if (!Keychain.contains(NOTE_KEY)) return {error:'key', text:''};
  try {
    const req = new Request(NOTE_URL);
    req.method = 'PUT';
    req.timeoutInterval = 20;
    req.headers = {Authorization:'Bearer ' + Keychain.get(NOTE_KEY), 'User-Agent':'ai-dashboard/1.0', 'Content-Type':'application/json'};
    req.body = JSON.stringify(note);
    const raw = await req.loadString(), status = Number(req.response?.statusCode || 0);
    if (status === 401) { Keychain.remove(NOTE_KEY); return {error:'key', text:'キーが合いません'}; }
    if (status === 200) return {note:JSON.parse(raw).note};
    if (status === 409) return {error:'conflict', note:JSON.parse(raw).note};
    return {error:'other', text:status === 400 ? '入力内容を保存できません' : `サーバーのエラー（${status}）`};
  } catch { return {error:'other', text:'通信できません'}; }
}

// Runs inside the full-screen page, not in Scriptable. V is the data, noteInfo and movedSince
// come along with it. Data goes in as text only; titles and notes may contain anything.
function pageMain(V, noteInfo, movedSince) {
  const el = (t, c, ...k) => { const n = document.createElement(t); if (c) n.className = c; n.append(...k.filter(x => x !== '')); return n; };
  const list = el('div'), sheet = el('div', 'sheet');
  // Scriptable asks for the next message with wait() and answers with done().
  const queue = []; let waiting = null, reply = null, slid = 0;
  window.wait = done => { if (queue.length) done(queue.shift()); else waiting = done; };
  window.release = () => { const w = waiting; waiting = null; if (w) w(null); };
  window.done = answer => { const r = reply; reply = null; if (r) r(answer); };
  function send(message) {
    return new Promise(ok => {
      const timer = setTimeout(() => window.done({error:'other', text:'応答がありません'}), 30000);
      reply = x => { clearTimeout(timer); ok(x); };
      const text = JSON.stringify(message);
      if (waiting) { const w = waiting; waiting = null; w(text); } else queue.push(text);
    });
  }
  function wave(days) {
    const W = 10, B = 26, t = days.reduce((a, b) => a + b, 0), S = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(S, 'svg'), p = document.createElementNS(S, 'path');
    s.setAttribute('viewBox', `0 0 ${days.length * W} 28`); s.setAttribute('preserveAspectRatio', 'none');
    p.setAttribute('d', 'M0 ' + B + days.map((n, i) => (n ? `L${i * W + 1} ${B}L${i * W + 5} ${B - 24 * Math.min(1, Math.sqrt(n / 9))}L${i * W + 9} ${B}` : '') + `L${(i + 1) * W} ${B}`).join(''));
    if (!t) p.style.stroke = '#4a5a55';
    s.append(p);
    return el('div', 'wave', s, el('span', 'sub', t ? t + '回' : '動きなし'));
  }
  const who = r => { const n = el('span', 'sub'); if (r.ai) { n.textContent = r.ai[0]; n.style.color = r.ai[1]; } return n; };
  // A tile holds what fits half the screen; tapping it opens everything.
  function card(r) {
    const n = r.note, info = noteInfo(n), moved = movedSince(n, r.activity, V.generatedAt);
    const box = el('div', 'card ' + (info.shelved ? 'away' : r.level),
      el('div', 'name two', el('span', 'mark', info.shelved ? '–' : {high:'●', mid:'▲', none:'●'}[r.level]), r.name),
      n?.next ? el('div', 'next two', '→ ' + n.next) : el('div', 'work two', r.work || '作業の記録なし'), info.tag ? el('div', 'tag two', info.tag) : '',
      el('div', 'gap'), r.activity.length ? wave(r.activity) : '', moved ? el('div', 'sub wrap', moved) : '',
      el('div', 'why', r.short + (r.reasons.length > 1 ? ` ほか${r.reasons.length - 1}件` : '')),
      el('div', 'foot', who(r), el('span', 'sub', r.ago)));
    box.setAttribute('role', 'button'); box.tabIndex = 0;
    box.onclick = () => openSheet(r);
    box.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSheet(r); } };
    return box;
  }
  function detail(r) {
    const moved = movedSince(r.note, r.activity, V.generatedAt);
    return el('div', 'detail ' + r.level, el('div', 'foot', el('span', 'sub', (r.owner || 'ローカルのみ') + ' · ' + r.ago), who(r)),
      el('div', 'work', r.work || '作業の記録なし'), r.activity.length ? wave(r.activity) : '',
      ...(r.reasons.length ? r.reasons : ['問題なし']).map(x => el('div', 'why', x)),
      r.facts ? el('div', 'sub wrap', r.facts) : '', moved ? el('div', 'sub wrap', moved) : '');
  }
  function draw() {
    const here = V.repos.filter(r => !noteInfo(r.note).shelved), away = V.repos.filter(r => noteInfo(r.note).shelved);
    const hi = here.filter(r => r.level === 'high'), lo = here.filter(r => r.level !== 'high'), strip = el('div', 'strip', ...hi.map(card));
    slid = list.querySelector('.strip')?.scrollLeft || 0;
    list.replaceChildren(...(hi.length ? [el('h2', 'high', '● 要対応 ' + hi.length), strip] : []),
      el('h2', '', '活発順 ' + lo.length), el('div', 'list', ...lo.map(card)),
      ...(away.length ? [el('h2', '', '保留・終了 ' + away.length), el('div', 'list', ...away.map(card))] : []));
    strip.scrollLeft = slid;
  }
  function openSheet(r) {
    const field = (name, node) => { const l = el('label', '', name, node); return l; };
    const input = (tag, max, hint, value) => { const n = document.createElement(tag); if (max) n.maxLength = max; n.placeholder = hint; n.value = value || ''; return n; };
    let base = r.note;
    const next = input('input', 100, '動詞で終わる1行'), pick = document.createElement('select');
    for (const [v, t] of [['go', '進める'], ['wait', '待ち'], ['hold', '保留'], ['done', '終了']]) { const o = el('option', '', t); o.value = v; pick.append(o); }
    const waitFor = input('input', 60, '誰の・何を待っているか'), until = input('input', 0, ''), memo = input('textarea', 2000, '決めたことと理由、注意点、再開する場所');
    until.type = 'date';
    const key = input('input', 0, '43文字のキー'), keyBox = field('メモ用キー（最初の1回だけ。PCの .local/note-key.txt）', key);
    key.type = 'password'; keyBox.hidden = true;
    const waitBox = field('待っているもの', waitFor), untilBox = field('いつまで（空欄なら期限なし）', until);
    const status = el('div', 'status'), save = el('button', 'save', '保存'), close = el('button', 'close', '閉じる'), over = el('button', 'close', '自分の内容で上書き'), take = el('button', 'close', '相手の内容を読み込む');
    const fill = n => { next.value = n?.next || ''; pick.value = n?.state || 'go'; waitFor.value = n?.waiting || ''; until.value = n?.until || ''; memo.value = n?.memo || ''; };
    const values = () => ({next:next.value.trim(), state:pick.value, waiting:pick.value === 'wait' ? waitFor.value.trim() : '', until:pick.value === 'hold' && until.value || null, memo:memo.value.trim()});
    const show = () => { waitBox.hidden = pick.value !== 'wait'; untilBox.hidden = pick.value !== 'hold'; };
    const choose = on => { over.hidden = take.hidden = !on; save.hidden = on; };
    const leave = () => { sheet.classList.remove('on'); sheet.replaceChildren(); document.body.style.overflow = ''; };
    let opened = '';
    const unsaved = () => JSON.stringify(values()) !== opened;
    let sure = false;
    async function submit() {
      save.disabled = over.disabled = take.disabled = close.disabled = true; status.textContent = '保存中…';
      const got = await send({key:keyBox.hidden ? '' : key.value, note:{id:r.id, ...values(), version:base?.version || 0}});
      save.disabled = over.disabled = take.disabled = close.disabled = false;
      if (!got.error) { r.note = got.note; draw(); leave(); return; }
      if (got.error === 'key') { keyBox.hidden = false; status.textContent = got.text || 'メモ用キーを貼り付けて、もう一度保存してください'; key.focus(); return; }
      if (got.error === 'conflict') { base = got.note; choose(true); status.textContent = `別の場所で先に更新されています（次にやること: ${got.note?.next || 'なし'}）`; return; }
      status.textContent = '保存できませんでした: ' + got.text;
    }
    fill(base); show(); choose(false); opened = JSON.stringify(values());
    pick.onchange = show; save.onclick = submit; over.onclick = () => { choose(false); submit(); };
    take.onclick = () => { r.note = base; fill(base); show(); choose(false); opened = JSON.stringify(values()); status.textContent = ''; draw(); };
    close.onclick = () => { if (unsaved() && !sure) { sure = true; status.textContent = '保存していません。もう一度「閉じる」を押すと、変更を捨てます'; } else leave(); };
    // Without an id the PC has not sent one yet, so there is nothing to attach a note to.
    if (!r.id) { save.hidden = true; sheet.replaceChildren(el('div', 'box', el('h2', '', r.name), detail(r), el('div', 'act', close))); }
    else sheet.replaceChildren(el('div', 'box', el('h2', '', r.name), detail(r), field('次にやること', next), field('状態', pick), waitBox, untilBox, field('メモ', memo), keyBox,
      el('div', 'sub wrap', 'パスワードやキーは書かないでください。'), status, el('div', 'act', close, take, over, save)));
    sheet.classList.add('on'); sheet.scrollTop = 0; document.body.style.overflow = 'hidden';
  }
  const q = el('div', 'quota', ...V.quota.map(x => { const n = el('span', '', x.name, el('b', '', '残' + (x.left === null ? '—' : x.left + '%'))); n.style.color = x.color; return n; }));
  document.body.append(q, el('div', 'state', V.state), list, sheet);
  draw();
  // Frames only come while the page is really on screen. A touch proves the same.
  const seen = () => { window.drawn = true; };
  requestAnimationFrame(() => requestAnimationFrame(seen));
  addEventListener('pointerdown', seen);
}

// Full-screen page opened by a tap: tiles, two across. Urgent ones slide sideways, the rest scroll down.
function pageHtml(repos, usage, notes) {
  const names = ['claude', 'codex', 'antigravity'].filter(n => usage.data?.services?.[n]);
  const view = {
    generatedAt:repos.data.generatedAt,
    quota:names.map(n => ({name:AI[n][0], color:AI[n][1], left:remaining(usage.data.services[n])})),
    state:`${repos.error ? '⚠ ' + repos.error + ' · ' : ''}${ago(repos.data.generatedAt)}に更新${notes.error ? ` · ⚠ メモを読み込めません（${notes.error}）` : ''}`,
    repos:repos.data.repos.map(r => ({id:r.id || '', name:r.name, owner:r.owner, level:r.level, note:r.note || null, work:work(r), reasons:r.reasons, short:r.reasons.length ? brief(r.reasons[0]) : '問題なし', activity:r.activity || [],
      ai:r.ai ? AI[r.ai] : null, ago:ago(r.lastActivity),
      facts:[['未コミット', r.dirty], ['未push', r.unpushed], ['PR', r.prs], ['Issue', r.issues]].filter(x => x[1]).map(x => x.join(' ')).join('　')})),
  };
  return `<!DOCTYPE html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<style>
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;padding:18px 0 40px;background:#141c1b;color:#f1f5f3;font:15px/1.45 -apple-system,system-ui,sans-serif}
.quota,.state,h2,.list{padding:0 16px}.quota{display:flex;justify-content:space-between;gap:8px;font-size:14px}.quota b{font-size:18px;margin-left:5px;color:#f1f5f3}
.state{color:#a6b2ad;font-size:12px;margin-top:4px}h2{font-size:16px;margin:20px 0 8px}h2.high{color:#ff7b72}
.strip{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding:0 16px;padding:0 16px 6px;-webkit-overflow-scrolling:touch}
.strip .card{flex:0 0 44%;scroll-snap-align:start;background:#3d2627}.list{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px}
.card{display:flex;flex-direction:column;background:#22302d;border-radius:12px;padding:10px 11px;min-width:0;cursor:pointer;-webkit-tap-highlight-color:transparent}.card:active{filter:brightness(1.25)}.gap{flex:1}
.two{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}.work{font-size:13px;margin-top:3px;overflow-wrap:anywhere}.detail .work{font-size:15px}.foot{display:flex;justify-content:space-between;gap:8px;align-items:center}
.name{font-weight:700;font-size:15px;line-height:1.3;overflow-wrap:anywhere}.mark{margin-right:5px}.sub{color:#a6b2ad;font-size:12px;white-space:nowrap}.wrap{white-space:normal}
.high .mark,.high .why{color:#ff7b72}.mid .mark,.mid .why{color:#e8bd76}.none .mark{color:#4cc764}.why{font-size:12px;margin-top:2px;overflow-wrap:anywhere}.detail .why{font-size:13px;margin-top:4px}.away{opacity:.75}
.next{font-weight:700;font-size:13px;margin-top:3px;overflow-wrap:anywhere}.tag{font-size:13px;color:#8fd3c4;overflow-wrap:anywhere}
.foot{margin-top:4px}.foot .sub:first-child{white-space:normal;min-width:0}.strip::-webkit-scrollbar{display:none}
.wave{display:flex;align-items:center;gap:8px;margin:6px 0}svg{flex:1;min-width:0;height:28px}path{fill:none;stroke:#8fd3c4;stroke-width:1.6;vector-effect:non-scaling-stroke}
button{font:inherit;color:#f1f5f3;background:#33453f;border:0;border-radius:10px;padding:11px 14px;min-height:44px}button:disabled{opacity:.5}
.sheet{display:none;position:fixed;inset:0;background:rgba(0,0,0,.6);overflow-y:auto;padding:16px 12px 40vh}.sheet.on{display:block}
.box{background:#22302d;border-radius:16px;padding:4px 16px 16px;display:grid;gap:12px}.box h2{padding:0;margin:12px 0 0;overflow-wrap:anywhere}
label{display:grid;gap:4px;font-size:13px;color:#a6b2ad}input,select,textarea{font:16px/1.4 -apple-system,system-ui,sans-serif;color:#f1f5f3;background:#141c1b;border:1px solid #4a5a55;border-radius:10px;padding:10px 12px;width:100%;min-height:44px;color-scheme:dark}
textarea{min-height:130px}.status{font-size:13px;color:#e8bd76}.act{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}.save{background:#2f7d6b;font-weight:700;min-width:96px}
</style><body><script>
const V=${JSON.stringify(view).replace(/</g, '\\u003c')};
(${pageMain})(V, ${noteInfo}, ${movedSince});
</script></body></html>`;
}

const pause = ms => new Promise(ok => { const t = new Timer(); t.timeInterval = ms; t.schedule(() => ok(t)); });
const LOOK = `JSON.stringify({drawn:!!window.drawn, page:document.visibilityState, size:innerWidth + 'x' + innerHeight, parts:document.body ? document.body.children.length : 0})`;

// Opened from the widget, the page can stay black although it has loaded. So it is loaded once
// more when it is on screen, and again until it reports a drawn frame. Returns true to open it anew.
async function showAll(repos, usage, notes) {
  const view = new WebView(), html = pageHtml(repos, usage, notes);
  await view.loadHTML(html);
  let open = true, failed = 0, seen = '', drawn = false;
  const closed = view.present(true).then(() => { open = false; });
  const within = (work, ms) => Promise.race([closed, work.catch(e => `エラー: ${e?.message || e}`), pause(ms).then(() => '応答なし')]);
  for (let i = 1; i <= 5 && open && !drawn; i++) {
    await Promise.race([closed, pause(400)]);
    if (!open) break;
    const load = await within(view.loadHTML(html), 3000);
    if (open) await Promise.race([closed, pause(400 * i)]);
    const look = open ? await within(view.evaluateJavaScript(LOOK), 2000) : null;
    if (!open) break;
    seen = `${i}回目 ${typeof load === 'string' ? `読み込み${load} ` : ''}${look}`;
    try { drawn = JSON.parse(look).drawn === true; } catch {}
  }
  while (open && failed < 5) {
    const text = await Promise.race([closed, view.evaluateJavaScript('window.wait(completion)', true).catch(() => null)]);
    if (!open) break;
    if (typeof text !== 'string') { failed++; continue; }
    const answer = await saveNote(JSON.parse(text));
    if (open) await view.evaluateJavaScript(`window.done(${JSON.stringify(answer)}); null`).catch(() => { failed++; });
  }
  await closed;
  // The last wait() is still unanswered. Left like that, Scriptable may take this run as
  // unfinished and ignore the next tap on the widget. Not awaited: the page is gone.
  view.evaluateJavaScript('window.release(); null').catch(() => {});
  if (drawn || !seen) return false;
  const a = new Alert();
  a.title = '一覧を描けませんでした'; a.message = seen; a.addAction('もう一度開く'); a.addCancelAction('閉じる');
  return await a.presentAlert() === 0;
}

if (!config.runsInWidget && !Keychain.contains(REPO_KEY)) await askKey();
const [repos, usage, notes] = await Promise.all([
  get(REPO_URL, REPO_KEY, 'ai-dashboard-cache.json', d => d.schemaVersion === 1 && Array.isArray(d.repos)),
  get(USAGE_URL, USAGE_KEY, 'ai-dashboard-usage-cache.json', d => d.schemaVersion === 1 && !!d.services),
  get(NOTE_URL, REPO_KEY, 'ai-dashboard-notes-cache.json', d => d.schemaVersion === 1 && Array.isArray(d.notes)),
]);
for (const r of repos.data?.repos || []) r.note = notes.data?.notes.find(n => n.id === r.id);
const widget = buildWidget(repos, usage);
Script.setWidget(widget);
if (!config.runsInWidget) {
  // Started from the widget there is no console, so a failure has to say so itself.
  try {
    if (repos.error === 'キー不一致') { Keychain.remove(REPO_KEY); await askKey(); }
    if (repos.data) while (await showAll(repos, usage, notes)); else await widget.presentLarge();
  } catch (e) {
    const a = new Alert();
    a.title = '画面を開けませんでした'; a.message = String(e?.message || e); a.addAction('閉じる');
    await a.presentAlert();
  }
}
Script.complete();
