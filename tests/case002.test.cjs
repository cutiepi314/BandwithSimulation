// Run: node --test tests/case002.test.cjs
// Requires Node.js 22+ and Microsoft Edge on Windows; no npm packages needed.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const destination = '/ai_gone_rogue_case002.html';
const selector = `a[href="${destination}"]`;
let server, browser, socket, base, profile;
let sequence = 0;
const pending = new Map();
const pageErrors = [];

async function until(check, description) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out: ${description}`);
}

function cdp(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP timeout: ${method}`));
    }, 10000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true });
  assert.equal(result.exceptionDetails, undefined, JSON.stringify(result.exceptionDetails));
  return result.result.value;
}

async function home(width = 1280, height = 900) {
  await cdp('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: width < 600,
  });
  await cdp('Page.navigate', { url: base + '/' });
  await until(() => evaluate(`location.pathname === '/' && !!document.querySelector(${JSON.stringify(selector)})`), 'home card');
  assert.equal(await evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`), 1);
}

async function assertDestination() {
  await until(()=>evaluate("location.pathname === '/ai_gone_rogue_case002.html' && document.querySelectorAll('#missions > article').length === 10"),'CASE 002 initialized');
  assert.match(await evaluate("document.querySelector('h1').textContent"),/AI Gone\s*Rogue/);
  assert.equal(await evaluate("document.getElementById('nick').required"),true);
  assert.deepEqual(pageErrors,[]);
}

async function screenshot(name) {
  if (process.env.DETECTIVE_SCREENSHOTS !== '1') return;
  await new Promise(resolve => setTimeout(resolve, 250));
  const image = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(root, 'tmp', 'case002-review', name + '.png'), Buffer.from(image.data, 'base64'));
}

before(async () => {
  // Serve the real files over HTTP, as root-relative links do on the deployed site.
  server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const file = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!['index.html', destination.slice(1)].includes(file)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(path.join(root, file)).pipe(response);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const output = path.join(root, 'tmp', 'case002-review');
  fs.mkdirSync(output, { recursive: true });
  profile = fs.mkdtempSync(path.join(output, 'profile-'));
  browser = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' });
  let launchError;
  browser.on('error', error => { launchError = error; });
  const portFile = path.join(profile, 'DevToolsActivePort');
  await until(() => {
    if (launchError) throw launchError;
    return fs.existsSync(portFile);
  }, 'headless Edge startup');
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (pending.has(message.id)) {
      const callback = pending.get(message.id);
      clearTimeout(callback.timer);
      pending.delete(message.id);
      if (message.error) callback.reject(new Error(message.error.message));
      else callback.resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') {
      pageErrors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    }
  });
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Network.enable');
  // The navigation test must never access the live Firebase service.
  await cdp('Network.setBlockedURLs', { urls: ['https://*', 'http://www.*'] });
}, { timeout: 30000 });

after(async () => {
  if (socket?.readyState === WebSocket.OPEN) {
    await cdp('Browser.close').catch(() => {});
    socket.close();
  }
  if (browser && browser.exitCode === null) browser.kill();
  if (server) await new Promise(resolve => server.close(resolve));
});

test('preservation: ten updated missions, six portraits and identical setup downloads', () => {
  const crypto = require('node:crypto');
  const vm = require('node:vm');
  const html = fs.readFileSync(path.join(root,destination),'utf8');
  const baseline = JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/case002-preservation.json'),'utf8'));
  const hash = value => crypto.createHash('sha256').update(value).digest('hex');
  assert.deepEqual(JSON.parse(html.match(/const MISSIONS=([\s\S]*?);\s*const SETUP=/)[1]),baseline.missions);
  assert.deepEqual([...html.matchAll(/<img src="([^"]+)"/g)].map(match=>hash(match[1])),baseline.portraits);
  const setup = Buffer.from(html.match(/const SETUP="([^"]+)"/)[1],'base64');
  assert.equal(hash(setup),baseline.setupHash);
  assert.deepEqual(setup,fs.readFileSync(path.join(root,'ai_gone_rogue_setup.sh')));
  assert.ok(setup.toString().includes('ROOT=$(mktemp -d "$PWD/nova_case_XXXXXX")'));
  assert.ok(html.includes('Math.max(0,10000-2*seconds()-100*countHints())'));
  for (const [,attributes,source] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/\bsrc=/.test(attributes)) new vm.Script(source);
  }
});

test('home navigation and cyber dashboard initialize the complete game', async () => {
  await home(1440,1100);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await assertDestination();
  await until(()=>evaluate("[...document.querySelectorAll('.suspect img')].every(image=>image.complete && image.naturalWidth>0)"),'portraits loaded');
  assert.equal(await evaluate("document.querySelectorAll('.suspect img').length"),6);
  assert.equal(await evaluate("document.querySelectorAll('.suspects > .suspect').length"),6,'NOVA is a sibling of the five existing suspects');
  assert.equal(await evaluate("document.querySelectorAll('.neural-rail').length"),2);
  assert.equal(await evaluate("document.querySelectorAll('.snowflake').length"),0);
  assert.equal(await evaluate("[...document.querySelectorAll('.nav-links a,.cover-actions a')].every(link=>document.querySelector(link.getAttribute('href')))"),true);
  assert.equal(await evaluate("document.querySelectorAll('#reportForm label').length"),11);
  assert.equal(await evaluate("document.querySelectorAll('.hypothesis-grid > div').length"),3);
  assert.equal(await evaluate("document.getElementById('result').hidden"),true);
  await screenshot('case002-desktop');
  await evaluate("document.getElementById('suspects').scrollIntoView()");
  await screenshot('case002-suspects');
  await evaluate("document.querySelector('.nova-suspect > summary').click()");
  assert.equal(await evaluate("document.querySelector('.nova-suspect').open"),true);
  assert.match(await evaluate("document.querySelector('.nova-suspect').textContent"),/Robím to, na čo som bola naprogramovaná/);
  await evaluate("document.querySelector('.nova-suspect').scrollIntoView()");
  await screenshot('case002-nova');
});

test('workspace guide, Bash download and free equipment case work', async () => {
  await home();
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await assertDestination();
  assert.equal(await evaluate("document.getElementById('workspaceCode').textContent"),'cd ~\nmkdir -p priezvisko\ncd priezvisko\nexplorer.exe .');
  assert.equal(await evaluate("document.getElementById('setupCode').textContent"),'cd ~\ncd priezvisko\nbash ai_gone_rogue_setup.sh');
  await evaluate("window.testDownload=null; window.download=(name,data,type)=>{ window.testDownload={name,data:typeof data==='string'?data:new TextDecoder().decode(data),type}; }; document.getElementById('downloadSetup').click()");
  const download=await evaluate('window.testDownload');
  assert.equal(download.name,'ai_gone_rogue_setup.sh');
  assert.equal(download.data,fs.readFileSync(path.join(root,'ai_gone_rogue_setup.sh'),'utf8'));
  await evaluate("document.querySelector('.briefcase > summary').focus()");
  for(const type of ['keyDown','char','keyUp']) await cdp('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='char'?{text:'\r'}:{})});
  await until(()=>evaluate("document.querySelector('.briefcase').open"),'case opened by keyboard');
  assert.equal(await evaluate("document.querySelectorAll('.case-handle').length"),1);
  assert.equal(await evaluate("document.querySelectorAll('.case-latch').length"),2);
  assert.equal(await evaluate("document.querySelectorAll('.command-entry').length"),8);
  await evaluate("document.getElementById('detective-briefcase').scrollIntoView()");
  await screenshot('case002-open-case');
  await evaluate("document.querySelectorAll('.command-entry').forEach(entry=>entry.open=true)");
  assert.equal(await evaluate("document.getElementById('hintStatus').textContent"),'Nápovedy: 0');
  assert.equal(await evaluate("document.getElementById('clock').textContent"),'00:00');
});

test('mobile, theme persistence and reduced motion preserve accessibility', async () => {
  await home(1440,1000);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await assertDestination();
  assert.equal(await evaluate('document.documentElement.dataset.theme'),'dark');
  await evaluate("document.getElementById('themeToggle').click(); document.getElementById('neuralToggle').click()");
  assert.equal(await evaluate('document.documentElement.dataset.theme'),'light');
  assert.equal(await evaluate('document.documentElement.dataset.neural'),'off');
  await screenshot('case002-light');
  await cdp('Page.reload');
  await until(()=>evaluate("document.querySelectorAll('.mission').length===10"),'restored page');
  assert.equal(await evaluate('document.documentElement.dataset.theme'),'light');
  assert.equal(await evaluate('document.documentElement.dataset.neural'),'off');
  await evaluate("document.getElementById('themeToggle').click(); document.getElementById('neuralToggle').click()");
  for(const width of [768,375,320]) {
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'),true,`Page fits ${width}px`);
    await evaluate("document.querySelector('.briefcase').open=true; document.querySelectorAll('.command-entry').forEach(entry=>entry.open=true); document.querySelector('.suspect').open=true");
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'),true,`Expanded content fits ${width}px`);
    if(width===375) {
      await evaluate('window.scrollTo(0,0)'); await screenshot('case002-mobile');
      await evaluate("document.querySelector('.briefcase').open=false; document.getElementById('detective-briefcase').scrollIntoView()");
      await screenshot('case002-mobile-case');
    }
  }
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  // Reload under the emulated preference: background headless renderers can defer MQL change events.
  await cdp('Page.reload');
  await until(()=>evaluate("document.querySelectorAll('.mission').length===10 && document.documentElement.dataset.neural === 'off'"),'reduced motion honored');
  assert.equal(await evaluate("document.getElementById('neuralToggle').disabled"),true);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.neural-flow')).animationName"),'none');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await cdp('Page.reload');
  await until(()=>evaluate('document.documentElement.dataset.neural === "on"'),'animation preference restored');
});

test('blocked Firebase falls back to the original local leaderboard', async () => {
  await home();
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await assertDestination();
  await until(()=>evaluate("document.getElementById('hallStatus').textContent.includes('nedostupný')"),'offline fallback');
  assert.match(await evaluate("document.getElementById('hallMode').textContent"),/Lokálny rebríček/);
  assert.equal(await evaluate("document.getElementById('refreshHall').disabled"),false);
  assert.deepEqual(pageErrors,[]);
});

test('all ten missions, final resolution, complete report, publication and reset work', async () => {
  await home(1440,1000);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await assertDestination();
  await evaluate("document.getElementById('nick').value='TestovaciAgent'; document.getElementById('startForm').requestSubmit()");
  assert.equal(await evaluate("document.getElementById('startForm').hidden"),true);
  await evaluate("state.started=Date.now()-62000; document.querySelector('#mission-0 > div > button').click(); update()");
  assert.equal(await evaluate("document.getElementById('clock').textContent"),'01:02');
  assert.equal(await evaluate("document.getElementById('hintStatus').textContent"),'Nápovedy: 1');
  assert.equal(await evaluate('points()'),9776);
  await evaluate("document.getElementById('answer-0').value='nespravna'; document.querySelector('#mission-0 form').requestSubmit()");
  assert.match(await evaluate("document.querySelector('#mission-0 .error').textContent"),/nesedí/);
  await evaluate("document.getElementById('mission-0').scrollIntoView()"); await screenshot('case002-active-mission');
  const answers=['NT-6048','20:46','NEXUS7','P1','20:44','PERMISSION_DENIED','SUCCESS','investormi','ORION42','Viktor'];
  for(let index=0;index<answers.length;index++) {
    await evaluate(`document.getElementById('answer-${index}').value=${JSON.stringify(answers[index])}; document.querySelector('#mission-${index} form').requestSubmit()`);
    assert.equal(await evaluate('state.done'),index+1);
    if(index===8)assert.equal(await evaluate("document.getElementById('result').hidden"),true,'Solution stays hidden until the tenth mission');
  }
  assert.equal(await evaluate("document.getElementById('result').hidden"),false);
  assert.equal(await evaluate("document.querySelectorAll('.mission.solved').length"),10);
  assert.equal(await evaluate("document.getElementById('progress').value"),10);
  assert.match(await evaluate("document.querySelector('.case-resolution').textContent"),/Viktor/);
  assert.match(await evaluate("document.querySelector('.case-resolution').textContent"),/PERMISSION_DENIED/);
  assert.match(await evaluate("document.getElementById('hall').textContent"),/TestovaciAgent/);
  assert.equal(await evaluate('points()'),await evaluate('Math.max(0,10000-2*seconds()-100*countHints())'));
  const resultSeconds=await evaluate('seconds()');
  await evaluate('state.started-=10000;state.finished-=10000;update()');
  assert.equal(await evaluate('seconds()'),resultSeconds,'Timer stops at completion');
  await evaluate(`window.testDownload=null; window.download=(name,data,type)=>{window.testDownload={name,data,type}};
    ['culprit','cause','motive','when','aiSuspicion','aiPermissions','updateEvidence','path','evidence','falseLead','commands'].forEach(id=>{const el=document.getElementById(id);el.value='Test '+id;el.dispatchEvent(new Event('input'))});
    document.getElementById('reportForm').requestSubmit()`);
  const report=await evaluate('window.testDownload');
  assert.equal(report.name,'vysetrovanie_002.txt');
  for(const text of ['CASE 002 — AI Gone Rogue','Test culprit','Test evidence','Test when','Test aiSuspicion','Test aiPermissions','Test updateEvidence','Skóre:']) assert.ok(report.data.includes(text));
  // Exercise the real publication handler against a Firestore-shaped stub; no live writes.
  await evaluate(`window.sharedResult=null;window.sharedWrites=0;
    caseFirebase=async()=>({store:{},user:{uid:'test-agent'},db:{
      doc:()=>({}),collection:()=>({}),orderBy:()=>({}),limit:()=>({}),query:()=>({}),
      getDocs:async()=>({docs:window.sharedResult?[{data:()=>window.sharedResult}]:[]}),
      runTransaction:async (store,callback)=>callback({
        get:async()=>({exists:()=>!!window.sharedResult,data:()=>window.sharedResult}),
        set:(reference,data)=>{window.sharedResult=data;window.sharedWrites++}
      })
    }});document.getElementById('publishScore').click()`);
  await until(()=>evaluate("!document.getElementById('publishScore').disabled"),'publication handler completed');
  assert.match(await evaluate("document.getElementById('publishStatus').textContent"),/bol zverejnený/,
    JSON.stringify(await evaluate("({status:document.getElementById('publishStatus').textContent,result:window.sharedResult,writes:window.sharedWrites,finished:state.finished})")));
  assert.deepEqual(await evaluate('Object.keys(window.sharedResult).sort()'),['hints','nick','rank','score','seconds']);
  assert.equal(await evaluate('window.sharedResult.nick'),'TestovaciAgent');
  assert.equal(await evaluate('window.sharedWrites'),1);
  await until(()=>evaluate("!document.getElementById('publishScore').disabled"),'publication button restored');
  await evaluate("document.getElementById('publishScore').click()");
  await until(()=>evaluate("document.getElementById('publishStatus').textContent.includes('rovnaký alebo lepší')"),'duplicate result preserved');
  assert.equal(await evaluate('window.sharedWrites'),1,'Equal result does not overwrite the best score');
  assert.equal(await evaluate("document.getElementById('hallMode').textContent"),'Spoločný rebríček CASE 002 · Firebase');
  await evaluate("document.getElementById('result').scrollIntoView()"); await screenshot('case002-result');
  await cdp('Page.reload');
  await until(()=>evaluate("document.querySelectorAll('.mission.solved').length===10"),'solved game restored');
  assert.equal(await evaluate("document.getElementById('cause').value"),'Test cause');
  assert.equal(await evaluate("document.getElementById('aiPermissions').value"),'Test aiPermissions');
  assert.equal(await evaluate("document.getElementById('updateEvidence').value"),'Test updateEvidence');
  await evaluate("caseFirebase=async()=>{throw {code:'permission-denied'}}; document.getElementById('publishScore').click()");
  await until(()=>evaluate("document.getElementById('publishStatus').textContent.includes('Firebase odmietol')"),'permission denied feedback');
  assert.ok(await evaluate("JSON.parse(localStorage.getItem(HALL_KEY)).some(row=>row.nick==='TestovaciAgent')"));
  await evaluate("window.confirm=()=>true; document.getElementById('reset').click()");
  assert.equal(await evaluate('state.done'),0);
  assert.equal(await evaluate("document.getElementById('startForm').hidden"),false);
  assert.equal(await evaluate("document.getElementById('cause').value"),'');
  assert.ok(await evaluate("JSON.parse(localStorage.getItem(HALL_KEY)).some(row=>row.nick==='TestovaciAgent')"));
  assert.deepEqual(pageErrors,[]);
});
