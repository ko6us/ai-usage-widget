// Scriptable: run once in the app to configure; then add a medium widget.
const KEY='ai-usage-widget-reader';
const ENDPOINT='https://ai-usage-widget.mq-gauss.workers.dev';
const fm=FileManager.local();
const cache=fm.joinPath(fm.documentsDirectory(),'ai-usage-widget-cache.json');
async function configureKey() {
  const a=new Alert();a.title='AI Usage 初期設定';
  a.message='読み取り専用キーを入力してください。Codex・Claudeのログイン情報は不要です。';
  a.addSecureTextField('読み取り専用キー');a.addAction('保存');a.addCancelAction('キャンセル');
  if(await a.presentAlert()===-1)return false;
  const value=a.textFieldValue(0).trim().replace(/^Bearer\s+/i,'');
  if(!/^[A-Za-z0-9_-]{43}$/.test(value)){
    const invalid=new Alert();invalid.title='キーの形式を確認';
    invalid.message='読み取りキーの43文字だけを貼り付けてください。説明文や見出しは含めません。';
    invalid.addAction('閉じる');await invalid.presentAlert();return false;
  }
  Keychain.set(KEY,value);
  return true;
}
if(!config.runsInWidget && !Keychain.contains(KEY)) {
  if(!await configureKey()){Script.complete();return;}
}
let data=null,offline=false,errorLabel='';
async function fetchUsage(){
  offline=false;errorLabel='';
  if(!Keychain.contains(KEY)){errorLabel='キー未設定';return;}
  if(!/^[A-Za-z0-9_-]{43}$/.test(Keychain.get(KEY).trim())){
    offline=true;errorLabel='キーの形式エラー';return;
  }
  let stage='通信',status=0;
  try {
    const req=new Request(ENDPOINT+'/v1/usage');req.timeoutInterval=25;
    req.headers={Authorization:'Bearer '+Keychain.get(KEY).trim(),'User-Agent':'ai-usage-widget/1.0',Accept:'application/json'};
    const raw=await req.loadString();
    status=Number(req.response?.statusCode||0);
    if(status!==200){
      errorLabel=status===401?'キー認証エラー (401)':status===403?'接続拒否 (403)':`HTTP ${status}`;
      throw Error('http');
    }
    stage='JSON形式';
    const result=JSON.parse(raw);
    stage='データ形式';
    if(result.schemaVersion!==1 || !result.services?.codex || !result.services?.claude)throw Error('schema');
    data=result;
    try{fm.writeString(cache,JSON.stringify(result));}catch{}
  }catch{
    offline=true;if(!errorLabel)errorLabel=stage+'エラー';
  }
}
await fetchUsage();
if(!config.runsInWidget && offline){
  const failure=new Alert();failure.title='使用量を取得できませんでした';
  failure.message=errorLabel+'\nキーはこの画面にもログにも表示していません。401はキー不一致、403はアクセス拒否、通信エラーは接続に失敗した状態です。';
  failure.addAction('再試行');failure.addAction('キーを入れ直す');failure.addCancelAction('閉じる');
  const choice=await failure.presentAlert();
  if(choice===0 || (choice===1 && await configureKey())){
    await fetchUsage();
    if(offline){const again=new Alert();again.title='取得結果';again.message=errorLabel;again.addAction('閉じる');await again.presentAlert();}
  }
}
if(!data && fm.fileExists(cache)){try{data=JSON.parse(fm.readString(cache));}catch{}}
const widget=new ListWidget();
widget.backgroundColor=new Color('#141c1b');widget.setPadding(0,0,0,0);
widget.refreshAfterDate=new Date(Date.now()+15*60*1000);
const now=Date.now()/1000;
function reset(at){
  if(!at)return 'リセット時刻なし';
  const mins=Math.ceil((at-now)/60);
  if(mins<=0)return 'リセット後・再取得待ち';
  if(mins>=1440)return `あと${Math.floor(mins/1440)}日${Math.floor(mins%1440/60)}時間`;
  if(mins<60)return `あと${mins}分`;
  return `あと${Math.floor(mins/60)}時間${mins%60}分`;
}
// Circle variant. Authentication, cache and refresh settings match AI Usage.
const canvas=new DrawContext();
canvas.size=new Size(338,158);canvas.respectScreenScale=true;canvas.opaque=true;
canvas.setFillColor(new Color('#141c1b'));canvas.fillRect(new Rect(0,0,338,158));
function text(x,y,value,size,color='#dce5e2',bold=false,width=146,height=22,align='left',mono=false){
  canvas.setFont(mono?Font.boldMonospacedSystemFont(size):bold?Font.boldSystemFont(size):Font.systemFont(size));
  canvas.setTextColor(new Color(color));
  if(align==='center')canvas.setTextAlignedCenter();
  else if(align==='right')canvas.setTextAlignedRight();else canvas.setTextAlignedLeft();
  canvas.drawTextInRect(String(value),new Rect(x,y,width,height));
}
function ring(cx,cy,remaining,color,radius=27,stroke=4){
  canvas.setFillColor(new Color('#34403d'));
  canvas.fillEllipse(new Rect(cx-radius-stroke/2,cy-radius-stroke/2,2*radius+stroke,2*radius+stroke));
  canvas.setFillColor(new Color('#141c1b'));
  canvas.fillEllipse(new Rect(cx-radius+stroke/2,cy-radius+stroke/2,2*radius-stroke,2*radius-stroke));
  // Overlapping round dots form a smooth arc, starting at 12 o'clock clockwise.
  if(remaining<=0)return;
  canvas.setFillColor(new Color(color));
  const sweep=2*Math.PI*remaining/100;
  const steps=Math.max(1,Math.ceil(sweep*radius*2));
  for(let i=0;i<=steps;i++){
    const angle=-Math.PI/2+sweep*i/steps;
    canvas.fillEllipse(new Rect(cx+radius*Math.cos(angle)-stroke/2,cy+radius*Math.sin(angle)-stroke/2,stroke,stroke));
  }
}
// Antigravity: show this model group's windows (e.g. 'Gemini'). Change to taste.
const AGY_GROUP='Gemini Models';
function windowsFor(name,service){
  let list=(service?.windows||[]).filter(w=>w.id!=='iguana_necktie');
  if(name==='antigravity'){
    const prefix=AGY_GROUP.toLowerCase();
    const mine=list.filter(w=>w.label.toLowerCase().startsWith(prefix));
    if(mine.length)list=mine.map(w=>({...w,label:w.label.slice(AGY_GROUP.length).trim()||w.label}));
    list=[...list].sort((a,b)=>(a.label.includes('週')?1:0)-(b.label.includes('週')?1:0));
  }
  return list;
}
// Two columns as before; a third column appears once Antigravity data exists.
const threeCols=!!data?.services?.antigravity;
const columns=threeCols
  ?[['codex','Codex','#78c6e0',9],['claude','Claude','#db9878',121],['antigravity','Antigravity','#9fd38a',233]]
  :[['codex','Codex','#78c6e0',11],['claude','Claude','#db9878',180]];
const G=threeCols
  ?{colW:100,title:14,dividers:[115.5,227.5]}
  :{colW:146,title:17,dividers:[168.5]};
// Nested rings: outer = weekly (1W), inner = 5 hours.
const OUTER={r:31,stroke:5},INNER={r:23,stroke:5},CY=76,WARN='#e88a76';
function lighten(hex,amount){
  const n=parseInt(hex.slice(1),16),c=[n>>16,(n>>8)&255,n&255].map(v=>Math.round(v+(255-v)*amount));
  return '#'+c.map(v=>v.toString(16).padStart(2,'0')).join('');
}
function isWeekly(w){return /週|week|seven_day|secondary/i.test(w.label+' '+w.id)}
function isFiveHour(w){return /5時間|5h|five_hour|primary/i.test(w.label+' '+w.id)}
function pickWindows(list){
  const weekly=list.find(isWeekly)||null;
  const five=list.find(w=>w!==weekly && isFiveHour(w))||list.find(w=>w!==weekly)||null;
  return {five,weekly};
}
const pct=w=>Math.max(0,Math.min(100,100-w.usedPercent));
canvas.setFillColor(new Color('#33413b'));
for(const d of G.dividers)canvas.fillRect(new Rect(d,14,0.5,129));
for(const [name,title,color,left] of columns){
  // Long titles (Antigravity) take the full width; '残り' is shown where it fits.
  const roomy=title.length*G.title*0.6<=G.colW-30;
  text(left,9,title,G.title,color,true,roomy?G.colW-28:G.colW,22);
  if(roomy)text(left+G.colW-30,14,'残り',9,'#a6b2ad',false,30,15,'right');
  const service=data?.services?.[name];
  const {five,weekly}=pickWindows(windowsFor(name,service));
  const stale=offline || service?.status!=='ok' || !service?.fetchedAt || now-service.fetchedAt>1200;
  if(!five && !weekly){
    text(left,57,'—',34,'#cdd6d2',true,G.colW,43);
    text(left,111,errorLabel || (service?.errorCode==='auth_required'?'ログイン待ち':service?.errorCode==='not_installed'?'CLI未導入':'取得待ち'),10,'#a6b2ad',false,G.colW,28);
  }else{
    const cx=left+G.colW/2;
    const tone=(w,base)=>stale?'#687b73':pct(w)<=20?WARN:base;
    const rows=[];
    // Outer first: each ring fills its own centre, so the inner ring is drawn on top.
    if(weekly){ring(cx,CY,pct(weekly),tone(weekly,color),OUTER.r,OUTER.stroke);rows[1]=['1W',weekly,tone(weekly,color)];}
    else ring(cx,CY,0,color,OUTER.r,OUTER.stroke);
    if(five){const c=tone(five,lighten(color,0.35));ring(cx,CY,pct(five),c,INNER.r,INNER.stroke);rows[0]=['5h',five,c];}
    else ring(cx,CY,0,color,INNER.r,INNER.stroke);
    // Centre: two lines, label right-aligned to the middle, value to its right.
    for(const [i,row] of rows.entries()){
      if(!row)continue;
      const [lab,w]=row,y=CY-14+i*13,v=Math.round(pct(w));
      text(cx-20,y+3,lab,7.5,'#a6b2ad',false,19,11,'right');
      // 100% (unused) shows as '-'.
      text(cx+1,y,v>=100?'-':String(v),11,stale?'#a4afa9':v<=20?WARN:'#f1f5f3',true,24,14,'left',true);
    }
    // Reset lines, each with a dot in its ring's colour.
    for(const [i,row] of rows.entries()){
      if(!row)continue;
      const [lab,w,c]=row,y=112+i*12;
      canvas.setFillColor(new Color(c));canvas.fillEllipse(new Rect(left+1,y+4,4,4));
      text(left+8,y,`${lab} ${reset(w.resetsAt)}`,8,'#a6b2ad',false,G.colW-8,12);
    }
  }
  if(service?.fetchedAt){
    const date=new Date(service.fetchedAt*1000);
    const hh=String(date.getHours()).padStart(2,'0'),mm=String(date.getMinutes()).padStart(2,'0');
    text(left,141,`${stale?'停止 · ':''}取得 ${hh}:${mm}`,8.5,stale?'#e8bd76':'#92a299',false,G.colW,14);
  }
}
widget.backgroundImage=canvas.getImage();
Script.setWidget(widget);
if(!config.runsInWidget)await widget.presentMedium();
Script.complete();
