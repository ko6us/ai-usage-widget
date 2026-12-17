import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
// Runs each widget end to end against mocks and records every drawn text box.
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const payload=withAgy=>({schemaVersion:1,services:{
  codex:{status:'ok',fetchedAt:Math.floor(Date.now()/1000),windows:[{id:'codex:primary',label:'5時間',usedPercent:0,resetsAt:Math.floor(Date.now()/1000)+7300},{id:'codex:secondary',label:'週間',usedPercent:12,resetsAt:Math.floor(Date.now()/1000)+300000}]},
  claude:{status:'ok',fetchedAt:Math.floor(Date.now()/1000),windows:[{id:'five_hour',label:'5時間',usedPercent:55,resetsAt:null},{id:'seven_day',label:'週間',usedPercent:20,resetsAt:null}]},
  ...(withAgy?{antigravity:{status:'ok',fetchedAt:Math.floor(Date.now()/1000),windows:[
    {id:'claude-and-gpt:5時間',label:'Claude and GPT 5時間',usedPercent:5,resetsAt:null},
    {id:'gemini:週間',label:'Gemini 週間',usedPercent:30,resetsAt:null},
    {id:'gemini:5時間',label:'Gemini 5時間',usedPercent:70,resetsAt:null}]}}:{})}});
async function render(file,withAgy){
  const source=await readFile(new URL('../scriptable/'+file,import.meta.url),'utf8');
  const texts=[];
  class Color{constructor(v){this.v=v}} class Rect{constructor(x,y,w,h){Object.assign(this,{x,y,w,h})}} class Size{}
  class DrawContext{setFont(){}setTextColor(){}setTextAlignedLeft(){}setTextAlignedRight(){}setTextAlignedCenter(){}setFillColor(){}fillRect(){}fillEllipse(){}
    drawTextInRect(t,r){texts.push({t,...r})} getImage(){return {}}}
  const Font={boldMonospacedSystemFont:()=>0,boldSystemFont:()=>0,systemFont:()=>0};
  class ListWidget{setPadding(){}presentMedium(){}}
  class Request{async loadString(){this.response={statusCode:200};return JSON.stringify(payload(withAgy));}}
  const fm={documentsDirectory:()=>'',joinPath:()=>'',writeString:()=>{},fileExists:()=>false};
  const run=new AsyncFunction('config','Keychain','FileManager','Request','Alert','Script','DrawContext','Color','Rect','Size','Font','ListWidget',source);
  await run({runsInWidget:true},{contains:()=>true,get:()=>'r'.repeat(43)},{local:()=>fm},Request,class{},{complete(){},setWidget(){}},DrawContext,Color,Rect,Size,Font,ListWidget);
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
    assert.ok(right.some(x=>x.t==='5時間'));assert.ok(right.some(x=>x.t==='週間'));
    // 5時間 is drawn before 週間 and the Claude/GPT group is not shown.
    assert.ok(right.findIndex(x=>x.t==='5時間')<right.findIndex(x=>x.t==='週間'));
    assert.ok(!t.some(x=>String(x.t).includes('GPT')));
    for(const x of t)assert.ok(x.x>=0 && x.x+x.w<=338+0.5,`${x.t} overflows: ${x.x}+${x.w}`);
  });
}
