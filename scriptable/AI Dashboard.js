// Scriptable: run once in the app to enter the key, then add a medium or large widget.
// Top: AI quota from the existing ai-usage-widget (its saved key is reused).
// Below: the busiest repositories, in the order the collector sends. Tapping opens the full list.
const REPO_KEY = 'ai-dashboard-reader', USAGE_KEY = 'ai-usage-widget-reader';
const REPO_URL = 'https://ai-dashboard.mq-gauss.workers.dev/v1/repos';
const USAGE_URL = 'https://ai-usage-widget.mq-gauss.workers.dev/v1/usage';
const AI = {claude:['Claude', '#db9878'], codex:['Codex', '#78c6e0'], antigravity:['Antigravity', '#9fd38a'],
  copilot:['Copilot', '#a99cf0'], jules:['Jules', '#e58ab4']};
const BG = new Color('#141c1b'), INK = new Color('#f1f5f3'), SUB = new Color('#a6b2ad'), PANEL = new Color('#22302d'), PULSE = new Color('#8fd3c4'), FLAT = new Color('#4a5a55');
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
// The tap-through list cannot colour a mark on its own, so it uses coloured symbols.
const LIST_MARK = {high:'🔴 ', mid:'🟡 ', none:'🟢 '};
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
  const size = 10;
  const box = row.addStack();
  box.layoutVertically();
  if (compact) box.setPadding(wave ? 4 : 6, 8, wave ? 4 : 6, 8); else box.setPadding(6, 9, 6, 9);
  box.cornerRadius = 8;
  if (!r) { box.addStack().addSpacer(); return; }  // keeps an odd last panel at half width
  box.backgroundColor = PANEL;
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

function buildWidget(repos, usage) {
  const compact = config.widgetFamily === 'medium';
  const w = new ListWidget();
  w.backgroundColor = BG;
  if (compact) w.setPadding(9, 12, 9, 12); else w.setPadding(14, 12, 12, 12);
  w.url = URLScheme.forRunningScript();
  w.refreshAfterDate = new Date(Date.now() + 15 * 60000);
  const list = repos.data?.repos || [];
  const at = repos.data?.generatedAt, old = repos.error || !at || now - at > 3600 || repos.data.staleSources.length;
  const state = `${old ? '⚠ ' : ''}${repos.error ? repos.error + ' ' : ''}${ago(at)}`;
  quotaRow(w, usage);
  // Medium has no room for the counts, but a warning about old data always shows.
  if (!compact || old) {
    w.addSpacer(compact ? 2 : 8);
    const head = w.addStack();
    if (!compact) {
      label(head, `${MARK.high}要対応 ${list.filter(r => r.level === 'high').length}`, 13, LEVEL.high, true);
      head.addSpacer(8);
      label(head, `${MARK.mid}注意 ${list.filter(r => r.level === 'mid').length}`, 13, LEVEL.mid, true);
    }
    head.addSpacer();
    label(head, state, compact ? 9 : 10, old ? LEVEL.mid : SUB);
  }
  const shown = list.slice(0, compact ? 4 : 8), gap = compact ? 5 : 6;
  // Shorter medium widgets, and the old-data warning, leave no room for the waveform.
  const wave = !compact || (!old && Device.screenSize().height >= 750);
  for (let i = 0; i < shown.length; i += 2) {
    w.addSpacer(gap);
    const row = w.addStack();
    panel(row, shown[i], compact, wave);
    row.addSpacer(gap);
    panel(row, shown[i + 1], compact, wave);
  }
  if (repos.data && !list.length) { w.addSpacer(gap); label(w, 'レポがありません', 12, INK); }
  w.addSpacer();
  return w;
}

async function showAll(repos) {
  const table = new UITable();
  table.showSeparators = true;
  for (const r of repos.data.repos) {
    const row = new UITableRow();
    row.height = 34 + 18 * (Math.max(1, r.reasons.length) + (work(r) ? 1 : 0));
    row.dismissOnSelect = false;
    const facts = [r.dirty ? `未コミット${r.dirty}` : '', r.unpushed ? `未push${r.unpushed}` : '', r.prs ? `PR${r.prs}` : ''].filter(Boolean).join(' · ');
    const left = row.addText(LIST_MARK[r.level] + r.name, [work(r), ...(r.reasons.length ? r.reasons : [facts || '問題なし'])].filter(Boolean).join('\n'));
    left.widthWeight = 70; left.subtitleFont = Font.systemFont(12);
    const right = row.addText(r.ai ? AI[r.ai][0] : '—', ago(r.lastActivity));
    right.widthWeight = 30; right.rightAligned(); right.subtitleFont = Font.systemFont(12);
    table.addRow(row);
  }
  await table.present(true);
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
  if (repos.data) await showAll(repos); else await widget.presentLarge();
}
Script.complete();
