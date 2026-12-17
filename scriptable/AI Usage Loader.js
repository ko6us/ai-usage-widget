// AI Usage Loader
// Paste this into Scriptable once. Each run loads the widget code from the main branch
// on GitHub, so updates arrive by pushing to main: no more copy and paste.
// For the circular layout, set FILE to 'AI Usage Circle.js'.
// The read key stays in the Keychain under the same name as before.
const FILE='AI Usage.js';
const SRC='https://raw.githubusercontent.com/ko6us/ai-usage-widget/main/scriptable/'+encodeURIComponent(FILE);
const fm=FileManager.local();
const saved=fm.joinPath(fm.documentsDirectory(),'ai-usage-loader-'+FILE.replace(/\W+/g,'-'));
let code=null;
try{
  // GitHub raw is cached for 5 minutes (CDN and iOS). A unique query string skips that cache.
  const r=new Request(SRC+'?t='+Date.now());r.timeoutInterval=15;
  r.headers={'Cache-Control':'no-cache'};
  const t=await r.loadString();
  if(r.response?.statusCode===200 && t.includes('Script.setWidget')){code=t;fm.writeString(saved,t);}
}catch(_){}
// Offline or GitHub unreachable: run the last copy that loaded.
if(!code && fm.fileExists(saved))code=fm.readString(saved);
if(!code)throw new Error('本体のコードを取得できませんでした');
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
await new AsyncFunction(code)();
