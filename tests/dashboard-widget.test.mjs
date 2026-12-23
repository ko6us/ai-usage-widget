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

async function run({replies, code = src, keys = ['ai-dashboard-reader', 'ai-usage-widget-reader'], files = {}, inWidget = true, family = 'large', height = 844}) {
  const out = [], rows = [], sent = [], waves = [];
  const node = () => ({addText:t => { out.push(t); return {}; }, addStack:node, addSpacer(){}, addImage:i => { waves.push(i); return {}; }, layoutVertically(){}, centerAlignContent(){}, setPadding(){}, presentLarge:async () => {}});
  class UITable { addRow(r) { rows.push(r.cells); } async present() {} }
  class UITableRow { constructor() { this.cells = []; } addText(a, b) { this.cells.push([a, b]); return {rightAligned(){}}; } }
  class Request { constructor(u) { this.url = u; } async loadString() { sent.push(this); if (this.url.startsWith('https://raw.githubusercontent.com/')) { if (!replies.raw) throw Error('net'); this.response = {statusCode:replies.raw[0]}; return replies.raw[1]; } const r = replies[this.url.includes('usage') ? 'usage' : 'repos']; if (!r) throw Error('net'); this.response = {statusCode:r[0]}; return JSON.stringify(r[1]); } }
  const g = {
    ListWidget:function () { return node(); }, UITable, UITableRow, Request, Color:class {}, Alert:class {},
    Font:{boldSystemFont(){}, systemFont(){}}, Device:{screenSize:() => ({height})}, Size:class {}, Point:class { constructor(x, y) { this.x = x; this.y = y; } }, Path:class { p = []; move(a) { this.p.push(a); } addLine(a) { this.p.push(a); } },
    DrawContext:class { addPath(p) { this.path = p; } setStrokeColor(){} setLineWidth(){} strokePath(){} getImage() { return this.path.p; } }, URLScheme:{forRunningScript:() => 'x'}, Script:{setWidget(){}, complete(){}},
    Keychain:{contains:k => keys.includes(k), get:k => k + '-value', set(){}, remove(){}}, config:{runsInWidget:inWidget, widgetFamily:family},
    FileManager:{local:() => ({documentsDirectory:() => '', joinPath:(a, b) => b, fileExists:p => p in files, readString:p => files[p], writeString:(p, v) => { files[p] = v; }})},
  };
  Object.assign(globalThis, g); // the loader runs the body in global scope, as Scriptable does
  await new AsyncFunction(code)();
  return {out, rows, sent, files, waves};
}
test('quota and repositories appear together', async () => {
  const {out, sent} = await run({replies:{repos:[200, repos(9)], usage:[200, usage]}});
  assert.ok(out.includes('残30%'));                       // tightest window, not the first
  assert.equal(out.filter(x => x === '古').length, 1);    // old Codex reading is marked
  assert.ok(out.includes('● 要対応 9') && out.includes('repo0') && out.filter(x => /^repo\d/.test(x)).length === 8);
  for (const r of sent) assert.equal(r.headers.Authorization, `Bearer ${r.url.includes('usage') ? 'ai-usage-widget-reader' : 'ai-dashboard-reader'}-value`);
});
test('offline shows last copy and says so', async () => {
  const {out} = await run({replies:{}, files:{'ai-dashboard-cache.json':JSON.stringify(repos(1))}});
  assert.ok(out.includes('repo0') && out.some(x => x.startsWith('⚠ 通信エラー')));
});
test('one feed failing does not hide the other', async () => {
  const {out} = await run({replies:{repos:[200, repos(1)], usage:[401, {}]}});
  assert.ok(out.includes('repo0') && out.includes('AI残量: キー不一致'));
});
test('keeps the order it is sent, including repositories with nothing to do', async () => {
  const {out} = await run({replies:{repos:[200, {...repos(0), repos:[repo(5, 'none'), repo(2), repo(1, 'mid')]}], usage:[200, usage]}});
  assert.deepEqual(out.filter(x => /repo\d/.test(x)), ['repo5', 'repo2', 'repo1']);
  assert.deepEqual(out.filter(x => /^[●▲]$/.test(x)), ['●', '●', '▲']);
  assert.ok(out.includes('問題なし'));
});
test('never blank with no data', async () => {
  assert.ok((await run({replies:{repos:[200, repos(0)], usage:[200, usage]}})).out.includes('レポがありません'));
  assert.ok((await run({replies:{}, keys:[]})).out.some(x => x.includes('キー未設定')));
});
test('tapping lists every repository', async () => {
  const {rows} = await run({replies:{repos:[200, repos(9)], usage:[200, usage]}, inWidget:false});
  assert.equal(rows.length, 9);
  assert.equal(rows[0][0][0], '🔴 repo0');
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
test('medium shows four panels with work, short reason, AI and age', async () => {
  const data = repos(9);
  data.repos[0].reasons = ['mainに未push 14件（最古 11/13）', '二つ目'];
  data.repos[1].level = 'mid';
  data.repos[1].reasons = ['未コミット27件のまま22日停止'];
  data.repos[2].reasons = ['2か所のコピーに未コミットの変更'];
  data.repos[3].reasons = ['PRが57件開いたまま'];
  const {out} = await run({replies:{repos:[200, data], usage:[200, usage]}, family:'medium'});
  assert.deepEqual(out.filter(x => /^作業\d/.test(x)), ['作業0', '作業1', '作業2', '作業3']);
  for (const x of ['未push 14件', '未コミット27件', '2か所に変更', 'PR 57件', '▲', 'repo1', '1分']) assert.ok(out.includes(x), x);
  assert.ok(!out.includes('二つ目') && !out.some(x => x.includes('要対応')));
});
test('medium still warns about old data; an odd count is fine', async () => {
  const {out} = await run({replies:{}, files:{'ai-dashboard-cache.json':JSON.stringify(repos(3))}, family:'medium'});
  assert.ok(out.some(x => x.startsWith('⚠ 通信エラー')) && out.includes('repo2'));
});
test('older work is dated, missing work leaves no empty line', async () => {
  const data = repos(2), at = new Date(2026, 10, 5, 12).getTime() / 1000;
  data.repos[0].summaryAt = at;
  delete data.repos[1].summary; delete data.repos[1].summaryAt;
  const {out} = await run({replies:{repos:[200, data], usage:[200, usage]}, family:'medium'});
  assert.ok(out.includes('11/5 作業0') && !out.some(x => x === '' || /undefined|NaN/.test(x)));
});
test('waveform: flat when idle, higher when busier, capped, on one shared scale', async () => {
  const data = repos(3);
  data.repos[1].activity = [0, 0, 0, 0];
  delete data.repos[2].activity;
  const {out, waves} = await run({replies:{repos:[200, data], usage:[200, usage]}, family:'medium'});
  assert.equal(waves.length, 2);
  const top = (a, b) => Math.min(...waves[0].filter(p => p.x > a * 22 && p.x < b * 22).map(p => p.y));
  assert.ok(top(1, 2) > top(2, 3) && top(2, 3) === top(3, 4) && top(3, 4) >= 0);
  assert.equal(new Set(waves[1].map(p => p.y)).size, 1);
  assert.ok(out.includes('116回') && out.includes('動きなし'));
});
test('waveform gives way on small screens and to the old-data warning', async () => {
  const feed = {repos:[200, repos(4)], usage:[200, usage]};
  assert.equal((await run({replies:feed, family:'medium', height:667})).waves.length, 0);
  assert.equal((await run({replies:{...feed, repos:[500, {}]}, files:{'ai-dashboard-cache.json':JSON.stringify(repos(4))}, family:'medium'})).waves.length, 0);
  assert.equal((await run({replies:feed, height:667})).waves.length, 4);
});
