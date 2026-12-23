import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src = readFileSync(new URL('../scriptable/AI Dashboard.js', import.meta.url), 'utf8');
const AsyncFunction = (async () => {}).constructor;
const NOW = Math.floor(Date.now() / 1000);
const repo = (i, level = 'high') => ({name:'repo' + i, owner:'me', level, reasons:level === 'none' ? [] : ['理由' + i], lastActivity:NOW - 60, ai:'codex', dirty:1, unpushed:0, prs:0, issues:0, summary:'作業' + i, summaryAt:NOW - 60, activity:[0, 1, 16, 99]});
const repos = (n, extra = {}) => ({schemaVersion:1, generatedAt:NOW, staleSources:[], repos:Array.from({length:n}, (_, i) => repo(i)), ...extra});
const usage = {schemaVersion:1, services:{claude:{status:'ok', fetchedAt:NOW, windows:[{id:'a', label:'5h', usedPercent:20}, {id:'b', label:'w', usedPercent:70}]}, codex:{status:'ok', fetchedAt:NOW - 9999, windows:[{id:'a', label:'5h', usedPercent:0}]}}};

const loader = readFileSync(new URL('../scriptable/AI Dashboard Loader.js', import.meta.url), 'utf8');
const SAVED = 'ai-usage-loader-AI-Dashboard-js';

async function run({replies, code = src, keys = ['ai-dashboard-reader', 'ai-usage-widget-reader'], files = {}, inWidget = true, family = 'large', height = 844, param = null, page = null, broken = false, black = 0}) {
  const out = [], sent = [], waves = [], pages = [], alerts = []; let pending = 0, looks = 0, widget;
  const node = () => ({addText:t => { out.push(t); return {}; }, addStack:node, addSpacer(){}, addImage:i => { waves.push(i); return {}; }, layoutVertically(){}, centerAlignContent(){}, setPadding(){}, presentLarge:async () => {}});
  let close; const shut = new Promise(ok => { close = ok; });
  // page: messages the full-screen page would send; answers are collected, then it is closed.
  const answers = [], todo = [...(page || [])];
  class Timer { schedule(f) { setTimeout(f, 0); } }
  class WebView { async loadHTML(h) { pages.push(h); } present() { if (broken) return Promise.reject(Error('表示の失敗')); if (!todo.length) close(); return shut; }
    evaluateJavaScript(code) {
      if (code.includes('window.drawn')) { const drawn = ++looks > black; if (looks === 5 && !drawn) setTimeout(close, 5); return Promise.resolve(JSON.stringify({drawn})); }
      if (code.includes('completion')) return todo.length ? Promise.resolve(JSON.stringify(todo.shift())) : (pending++, new Promise(() => {}));
      if (code.includes('release')) { pending = 0; return new Promise(() => {}); }  // a closed page may never answer
      answers.push(JSON.parse(code.match(/done\((.*)\); null$/)[1]));
      if (!todo.length) setTimeout(close, 5);  // by then the script waits for the next message
      return Promise.resolve(null);
    } }
  class Request { constructor(u) { this.url = u; } async loadString() { sent.push(this); if (this.url.startsWith('https://raw.githubusercontent.com/')) { if (!replies.raw) throw Error('net'); this.response = {statusCode:replies.raw[0]}; return replies.raw[1]; } const r = this.method === 'PUT' ? replies.put : this.url.endsWith('/v1/notes') ? replies.notes : replies[this.url.includes('usage') ? 'usage' : 'repos']; if (!r) throw Error('net'); this.response = {statusCode:r[0]}; return JSON.stringify(r[1]); } }
  const g = {
    ListWidget:function () { return node(); }, WebView, Timer, args:{widgetParameter:param}, Request, Color:class {}, Alert:class { addAction(){} addCancelAction(){} async presentAlert() { alerts.push(this.message); return -1; } },
    Font:{boldSystemFont(){}, systemFont(){}}, Device:{screenSize:() => ({height})}, Size:class {}, Point:class { constructor(x, y) { this.x = x; this.y = y; } }, Path:class { p = []; move(a) { this.p.push(a); } addLine(a) { this.p.push(a); } },
    DrawContext:class { addPath(p) { this.path = p; } setStrokeColor(){} setLineWidth(){} strokePath(){} getImage() { return this.path.p; } }, Script:{name:() => 'AI Dashboard', setWidget(x){ widget = x; }, complete(){}},
    Keychain:{contains:k => keys.includes(k), get:k => k + '-value', set:k => { keys.push(k); }, remove:k => { keys.splice(keys.indexOf(k), 1); }}, config:{runsInWidget:inWidget, widgetFamily:family},
    FileManager:{local:() => ({documentsDirectory:() => '', joinPath:(a, b) => b, fileExists:p => p in files, readString:p => files[p], writeString:(p, v) => { files[p] = v; }})},
  };
  Object.assign(globalThis, g); // the loader runs the body in global scope, as Scriptable does
  await new AsyncFunction(code)();
  return {out, sent, files, waves, pages, answers, keys, alerts, pending, widget};
}
const mixed = (high, other) => ({...repos(0), repos:[...Array.from({length:other}, (_, i) => repo(100 + i, 'none')), ...Array.from({length:high}, (_, i) => repo(i))]});
const shown = out => out.filter(x => /^repo\d/.test(x));
test('quota on top, then urgent repositories, then the busiest of the rest', async () => {
  const {out, sent, widget} = await run({replies:{repos:[200, mixed(3, 9)], usage:[200, usage]}});
  assert.equal(widget.url, 'scriptable:///run/AI%20Dashboard');
  assert.ok(out.includes('残30%'));                       // tightest window, not the first
  assert.equal(out.filter(x => x === '古').length, 1);    // old Codex reading is marked
  assert.ok(out.includes('● 要対応 3'));
  assert.deepEqual(shown(out), ['repo0', 'repo1', 'repo2', 'repo100', 'repo101', 'repo102', 'repo103']);
  for (const r of sent) assert.equal(r.headers.Authorization, `Bearer ${r.url.includes('usage') ? 'ai-usage-widget-reader' : 'ai-dashboard-reader'}-value`);
});
test('urgent cards take turns whatever interval iOS picks, with no empty slot', async () => {
  const real = Date.now;
  try {
    for (const minutes of [5, 15, 30, 60, 240]) {
      const seen = new Set(), files = {};
      for (let i = 0; i < 4; i++) for (const again of [0, 2000]) {   // iOS may draw twice
        Date.now = () => real() + i * minutes * 60000 + again;
        const {out} = await run({replies:{repos:[200, mixed(7, 5)], usage:[200, usage]}, family:'medium', files});
        assert.equal(shown(out).length, 4);
        assert.deepEqual(shown(out).slice(2), ['repo100', 'repo101']);
        assert.ok(out.some(x => x === `● 要対応 7（${i + 1}/4）`), `${minutes} min, draw ${i}`);
        shown(out).slice(0, 2).forEach(x => seen.add(x));
      }
      assert.equal(seen.size, 7);
    }
  } finally { Date.now = real; }
});
test('a damaged turn file does not break the widget', async () => {
  for (const bad of ['{', 'null', '{"medium":{"page":"x"}}']) {
    const {out} = await run({replies:{repos:[200, mixed(7, 5)], usage:[200, usage]}, family:'medium', files:{'ai-dashboard-turns.json':bad}});
    assert.equal(shown(out).length, 4);
  }
});
test('closing the page leaves nothing waiting, and a failure is shown', async () => {
  const replies = {repos:[200, repos(2)], usage:[200, usage]};
  const page = [{key:'short', note:{}}];
  const fine = await run({replies, inWidget:false, page});
  assert.equal(fine.pending, 0);
  assert.deepEqual(fine.alerts, []);
  assert.deepEqual((await run({replies, inWidget:false, broken:true})).alerts, ['表示の失敗']);
});
test('a black page is loaded again on screen until it draws, then says what it saw', async () => {
  const replies = {repos:[200, repos(2)], usage:[200, usage], notes:[200, {schemaVersion:1, notes:[]}], put:[200, {note:{}}]};
  const page = [{key:'k'.repeat(43), note:{id:'me/repo0'}}];
  const ok = await run({replies, inWidget:false, page});
  assert.deepEqual([ok.pages.length, ok.alerts, ok.answers], [2, [], [{note:{}}]]);          // once hidden, once on screen
  const late = await run({replies, inWidget:false, page, black:2});
  assert.deepEqual([late.pages.length, late.alerts, late.answers], [4, [], [{note:{}}]]);    // saving still works afterwards
  const never = await run({replies, inWidget:false, page, black:5});
  assert.equal(never.pages.length, 6);
  assert.match(never.alerts[0], /^5回目 .*"drawn":false/);
});
test('widget parameter pins one section and page', async () => {
  const at = async (param, family = 'medium') => shown((await run({replies:{repos:[200, mixed(6, 6)], usage:[200, usage]}, family, param})).out);
  assert.deepEqual(await at('要対応'), ['repo0', 'repo1', 'repo2', 'repo3']);
  assert.deepEqual(await at('要対応2'), ['repo4', 'repo5']);
  assert.deepEqual(await at('活発 2'), ['repo104', 'repo105']);
  assert.equal((await at('なにか')).length, 4);
  assert.deepEqual(await at('要対応9'), []);
});
test('offline shows last copy and says so', async () => {
  const {out} = await run({replies:{}, files:{'ai-dashboard-cache.json':JSON.stringify(repos(1))}});
  assert.ok(out.includes('repo0') && out.some(x => x.startsWith('⚠ 通信エラー')));
});
test('one feed failing does not hide the other', async () => {
  const {out} = await run({replies:{repos:[200, repos(1)], usage:[401, {}]}});
  assert.ok(out.includes('repo0') && out.includes('AI残量: キー不一致'));
});
test('without urgent repositories the whole widget shows the busiest', async () => {
  const {out} = await run({replies:{repos:[200, {...repos(0), repos:[repo(5, 'none'), repo(1, 'mid'), repo(2, 'none')]}], usage:[200, usage]}, family:'medium'});
  assert.deepEqual(shown(out), ['repo5', 'repo1', 'repo2']);
  assert.deepEqual(out.filter(x => /^[●▲]$/.test(x)), ['●', '▲', '●']);
  assert.ok(out.includes('問題なし') && !out.some(x => x.includes('要対応')));
});
test('never blank with no data', async () => {
  assert.ok((await run({replies:{repos:[200, repos(0)], usage:[200, usage]}})).out.includes('レポがありません'));
  assert.ok((await run({replies:{}, keys:[]})).out.some(x => x.includes('キー未設定')));
});
test('tapping opens every repository; hostile text cannot leave its string', async () => {
  const data = mixed(2, 3);
  data.repos[0].summary = '</script><img src=x onerror=alert(1)>';
  const {pages} = await run({replies:{repos:[200, data], usage:[200, usage]}, inWidget:false});
  assert.equal(pages.length, 1);
  assert.match(pages[0], /\.list\{display:grid;grid-template-columns:repeat\(auto-fill,minmax\(130px,1fr\)\)/); // two tiles across even at 320pt
  const json = pages[0].match(/const V=(.*);\n/)[1];
  assert.equal(JSON.parse(json).repos.length, 5);
  assert.ok(!json.includes('<') && pages[0].split('<script>').length === 2 && pages[0].split('</script>').length === 2);
});
const feeds = {repos:[200, repos(1)], usage:[200, usage]};
test('loader runs the body from GitHub, keeps a copy, and sends no key there', async () => {
  const {out, files, sent} = await run({code:loader, replies:{...feeds, raw:[200, src]}});
  assert.ok(out.includes('repo0') && files[SAVED] === src);
  assert.ok(sent[0].url.startsWith('https://raw.githubusercontent.com/ko6us/ai-usage-widget/main/scriptable/AI%20Dashboard.js?'));
  assert.equal(sent[0].headers.Authorization, undefined);
});
test('loader falls back to the saved copy when GitHub is down or answers rubbish', async () => {
  for (const raw of [undefined, [404, '404: Not Found'], [200, '<html>']]) {
    const {out, files} = await run({code:loader, replies:{...feeds, raw}, files:{[SAVED]:src}});
    assert.ok(out.includes('repo0') && files[SAVED] === src);
  }
  await assert.rejects(run({code:loader, replies:feeds}));
});
test('panels show work, short reason, AI and age', async () => {
  const data = repos(4);
  data.repos[0].reasons = ['mainに未push 14件（最古 11/13）', '二つ目'];
  data.repos[1].reasons = ['未コミット27件のまま22日停止'];
  data.repos[2].reasons = ['2か所のコピーに未コミットの変更'];
  data.repos[3].reasons = ['PRが57件開いたまま'];
  const {out} = await run({replies:{repos:[200, data], usage:[200, usage]}});
  for (const x of ['作業0', '作業3', '未push 14件', '未コミット27件', '2か所に変更', 'PR 57件', '1分']) assert.ok(out.includes(x), x);
  assert.ok(!out.includes('二つ目'));
});
test('medium still warns about old data; an odd count is fine', async () => {
  const {out} = await run({replies:{}, files:{'ai-dashboard-cache.json':JSON.stringify(mixed(1, 2))}, family:'medium'});
  assert.ok(out.some(x => x.startsWith('⚠ 通信エラー')) && shown(out).length === 3);
});
test('older work is dated, missing work leaves no empty line', async () => {
  const data = repos(2), at = new Date(2026, 10, 5, 12).getTime() / 1000;
  data.repos[0].summaryAt = at;
  delete data.repos[1].summary; delete data.repos[1].summaryAt;
  const {out} = await run({replies:{repos:[200, data], usage:[200, usage]}, family:'medium'});
  assert.ok(out.includes('11/5 作業0') && !out.some(x => x === '' || /undefined|NaN/.test(x)));
});
test('waveform: flat when idle, higher when busier, capped, on one shared scale', async () => {
  const data = mixed(0, 3);
  data.repos[1].activity = [0, 0, 0, 0];
  delete data.repos[2].activity;
  const {out, waves} = await run({replies:{repos:[200, data], usage:[200, usage]}, family:'medium'});
  assert.equal(waves.length, 2);
  const top = (a, b) => Math.min(...waves[0].filter(p => p.x > a * 22 && p.x < b * 22).map(p => p.y));
  assert.ok(top(1, 2) > top(2, 3) && top(2, 3) === top(3, 4) && top(3, 4) >= 0);
  assert.equal(new Set(waves[1].map(p => p.y)).size, 1);
  assert.ok(out.includes('116回') && out.includes('動きなし'));
});
test('waveform: not on urgent cards, small screens, or beside a lone warning', async () => {
  const waves = async o => (await run({replies:{repos:[200, mixed(2, 4)], usage:[200, usage]}, family:'medium', ...o})).waves.length;
  assert.equal(await waves({}), 2);
  assert.equal(await waves({height:667}), 0);
  assert.equal(await waves({height:667, family:'large'}), 4);
  assert.equal(await waves({replies:{repos:[500, {}], usage:[200, usage]}, files:{'ai-dashboard-cache.json':JSON.stringify(mixed(0, 4))}}), 0);
});

const day = n => { const d = new Date(Date.now() + n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const note = (id, n = {}) => ({id, next:'', state:'go', waiting:'', until:null, memo:'', updatedAt:NOW, version:1, ...n});
const noted = (notes, high = 4, other = 2) => { const d = mixed(high, other); d.repos.forEach(r => { r.id = 'me/' + r.name; }); return {repos:[200, d], usage:[200, usage], notes:[200, {schemaVersion:1, notes}]}; };
test('next step replaces the latest work; waiting shows what for', async () => {
  const {out} = await run({replies:noted([note('me/repo0', {next:'公開する'}), note('me/repo1', {state:'wait', waiting:'返事'}), note('me/repo2', {memo:'覚え書き'})])});
  for (const x of ['→ 公開する', '待ち: 返事', '作業2']) assert.ok(out.includes(x), x);
  assert.ok(!out.includes('作業0') && !out.includes('覚え書き'));
});
test('on hold or finished leaves the list but stays counted, and comes back on its date', async () => {
  const held = [note('me/repo0', {state:'hold', until:day(1)}), note('me/repo1', {state:'done'}), note('me/repo2', {state:'hold', until:day(0)}), note('me/repo100', {state:'hold'})];
  for (const family of ['medium', 'large']) {
    const {out} = await run({replies:noted(held), family});
    assert.deepEqual(shown(out), ['repo2', 'repo3', 'repo101']);
    assert.ok(out.includes('● 要対応 2') && out.includes('保留・終了 3'));
  }
});
test('notes failing never hides repositories; the last copy is used', async () => {
  const first = await run({replies:noted([note('me/repo0', {state:'done'})])});
  const later = {...noted([]), notes:[503, {}]};
  assert.equal(shown((await run({replies:later})).out).length, 6);
  assert.equal(shown((await run({replies:later, files:first.files})).out).length, 5);
});
test('saving from the page: key asked once, sent only as a header', async () => {
  const msg = {key:'', note:{id:'me/repo0', next:'x', version:0}}, key = 'k'.repeat(43);
  const {answers, sent, keys, pages} = await run({replies:{...noted([]), put:[200, {ok:true, note:note('me/repo0', {next:'x'})}]}, inWidget:false, page:[msg, {...msg, key:'short'}, {...msg, key}, msg]});
  assert.deepEqual(answers.map(a => a.error || a.note.next), ['key', 'key', 'x', 'x']);
  const puts = sent.filter(r => r.method === 'PUT');
  assert.equal(puts.length, 2);
  assert.ok(puts.every(r => r.headers.Authorization === 'Bearer ai-dashboard-note-value' && !r.body.includes(key)));
  assert.ok(keys.includes('ai-dashboard-note') && !pages[0].includes('-value'));
});
test('saving from the page: wrong key is dropped, conflicts and failures are told apart', async () => {
  const at = async put => run({replies:{...noted([]), put}, inWidget:false, keys:['ai-dashboard-reader', 'ai-usage-widget-reader', 'ai-dashboard-note'], page:[{key:'', note:{id:'me/repo0'}}]});
  const wrong = await at([401, {}]);
  assert.ok(wrong.answers[0].error === 'key' && !wrong.keys.includes('ai-dashboard-note'));
  assert.equal((await at([409, {note:note('me/repo0', {next:'相手'})}])).answers[0].note.next, '相手');
  for (const put of [[503, {}], null]) assert.equal((await at(put)).answers[0].error, 'other');
});
