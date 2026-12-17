import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
// Runs each widget end to end against mocks and records every drawn text box.
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const payload=withAgy=>({schemaVersion:1,services:{
  codex:{status:'ok',fetchedAt:Math.floor(Date.now()/1000),windows:[{id:'codex:primary',label:'5時間',usedPercent:0,resetsAt:Math.floor(Date.now()/1000)+7300},{id:'codex:secondary',label:'週間',usedPercent:12,resetsAt:Math.floor(Date.now()/1000)+300000}]},
  claude:{status:'ok',fetchedAt:Math.floor(Date.now()/1000),windows:[{id:'five_hour',label:'5時間',usedPercent:55,resetsAt:null},{id:'seven_day',label:'週間',usedPercent:20,resetsAt:null}]},
  ...(withAgy?{antigravity:{status:'ok',fetchedAt:Math.floor(Date.now()/1000),windows:[
    {id:'claude-and-gpt-models:5時間',label:'Claude and GPT models 5時間',usedPercent:5,resetsAt:null},
    {id:'gemini:週間',label:'Gemini Models 週間',usedPercent:30,resetsAt:null},
    {id:'gemini:5時間',label:'Gemini Models 5時間',usedPercent:70,resetsAt:null}]}}:{})}});
async function render(file,withAgy,viaLoader=false){
  const widgetSource=await readFile(new URL('../scriptable/'+file,import.meta.url),'utf8');
  const source=viaLoader?(await readFile(new URL('../scriptable/AI Usage Loader.js',import.meta.url),'utf8')).replace("const FILE='AI Usage.js';",`const FILE=${JSON.stringify(file)};`):widgetSource;
  const fetched=[];
  const texts=[];
  class Color{constructor(v){this.v=v}} class Rect{constructor(x,y,w,h){Object.assign(this,{x,y,w,h})}} class Size{}
  class DrawContext{setFont(){}setTextColor(){}setTextAlignedLeft(){}setTextAlignedRight(){}setTextAlignedCenter(){}setFillColor(){}fillRect(){}fillEllipse(){}
    drawTextInRect(t,r){texts.push({t,...r})} getImage(){return {}}}
  const Font={boldMonospacedSystemFont:()=>0,boldSystemFont:()=>0,systemFont:()=>0};
  class ListWidget{setPadding(){}presentMedium(){}}
  class Request{constructor(url){this.url=url}async loadString(){fetched.push(this.url);this.response={statusCode:200};
    if(this.url.startsWith('https://raw.githubusercontent.com/'))return this.url.split('?')[0].endsWith(encodeURIComponent(file))?widgetSource:'404';
    return JSON.stringify(payload(withAgy));}}
  const fm={documentsDirectory:()=>'',joinPath:()=>'',writeString:()=>{},fileExists:()=>false};
  const run=new AsyncFunction('config','Keychain','FileManager','Request','Alert','Script','DrawContext','Color','Rect','Size','Font','ListWidget',source);
  // Real Scriptable APIs are globals, which code run by the loader also sees.
  Object.assign(globalThis,{config:{runsInWidget:true},Keychain:{contains:()=>true,get:()=>'r'.repeat(43)},FileManager:{local:()=>fm},Request,Alert:class{},Script:{complete(){},setWidget(){}},DrawContext,Color,Rect,Size,Font,ListWidget});
  await run({runsInWidget:true},{contains:()=>true,get:()=>'r'.repeat(43)},{local:()=>fm},Request,class{},{complete(){},setWidget(){}},DrawContext,Color,Rect,Size,Font,ListWidget);
  if(viaLoader)assert.ok(fetched.some(u=>u.split('?')[0].endsWith(encodeURIComponent(file))&&u.includes('?t=')));
  return texts;
}
for(const file of ['AI Usage.js','AI Usage Circle.js']){
  test(`${file}: two columns without Antigravity data`,async()=>{
    const t=await render(file,false);
    assert.ok(!t.some(x=>x.t==='Antigravity'));
    assert.ok(t.some(x=>x.t==='Claude'));
  });
  test(`${file}: three columns stay inside 338 pt and show the Gemini group`,async()=>{
    const t=await render(file,true);
    const title=t.find(x=>x.t==='Antigravity');assert.ok(title);
    const right=t.filter(x=>x.x>=title.x);
    if(file==='AI Usage Circle.js'){
      // Nested rings: centre shows 5h=70 and 1W=70 of Gemini Models, reset lines use 1W.
      assert.ok(right.some(x=>x.t==='5h'));assert.ok(right.some(x=>x.t==='1W'));
      assert.ok(!t.some(x=>String(x.t).includes('週')));
      assert.ok(right.some(x=>x.t==='30'));assert.ok(right.some(x=>x.t==='70'));
      assert.ok(right.some(x=>x.t==='1W リセット時刻なし'));
      // Codex 5h is 100% remaining and shows as '-'.
      assert.ok(t.some(x=>x.t==='-'));assert.ok(!t.some(x=>x.t==='100'));
    }else{
      assert.ok(right.some(x=>x.t==='5時間'));assert.ok(right.some(x=>x.t==='週間'));
      // 5時間 is drawn before 週間.
      assert.ok(right.findIndex(x=>x.t==='5時間')<right.findIndex(x=>x.t==='週間'));
    }
    assert.ok(!t.some(x=>String(x.t).includes('GPT')));
    assert.ok(!t.some(x=>String(x.t).startsWith('Models')));
    // resetsAt null still renders a reset line inside the column.
    assert.ok(right.some(x=>String(x.t).endsWith('リセット時刻なし')));
    for(const x of t)assert.ok(x.x>=0 && x.x+x.w<=338+0.5,`${x.t} overflows: ${x.x}+${x.w}`);
  });
}
for(const file of ['AI Usage.js','AI Usage Circle.js']){
  test(`Loader runs ${file} from main`,async()=>{
    const t=await render(file,true,true);
    assert.ok(t.some(x=>x.t==='Antigravity'));
  });
}
