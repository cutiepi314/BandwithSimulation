// Run: node --test tests/czos.test.cjs
// Requires Node.js 22+ and Microsoft Edge on Windows; no npm packages needed.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const destination = '/CzOS.html';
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
  await until(()=>evaluate("location.pathname === '/CzOS.html' && document.querySelectorAll('.mission').length === 6 && !!document.documentElement.dataset.snow"),'CzOS initialized');
  assert.match(await evaluate("document.title"),/Zachráň Vianoce/);
  assert.deepEqual(pageErrors,[]);
}
async function openActivity(width=1440,height=1050,resetStorage=true) {
  await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
  await cdp('Page.navigate',{url:base+destination});
  await assertDestination();
  if(resetStorage) {
    await evaluate("localStorage.removeItem('czos-progress-v1')");
    await cdp('Page.reload');
    await assertDestination();
  }
}

async function screenshot(name) {
  if (process.env.DETECTIVE_SCREENSHOTS !== '1') return;
  await new Promise(resolve => setTimeout(resolve, 250));
  const image = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(root, 'tmp', 'czos-review', name + '.png'), Buffer.from(image.data, 'base64'));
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
  const output = path.join(root, 'tmp', 'czos-review');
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

test('preserves all six missions, commands, answers, rewards and unchanged helper functions', () => {
  const vm=require('node:vm');
  const crypto=require('node:crypto');
  const html=fs.readFileSync(path.join(root,'CzOS.html'),'utf8');
  const fixture=JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/czos-preservation.json'),'utf8'));
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match=>match[1]);
  for(const script of scripts)new vm.Script(script);
  const mainScript=scripts.find(script=>script.includes('const completed = new Set()'));
  for(const name of ['copyCommand','downloadFile']) {
    const match=mainScript.match(new RegExp(`(?:async )?function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`));
    assert.ok(match,name+' found');
    assert.equal(crypto.createHash('sha256').update(match[0].replace(/\r\n/g,'\n')).digest('hex'),fixture.functions[name],name+' unchanged');
  }
  const answers=[...html.matchAll(/onclick="check\((\d+),'([^']+)','([^']+)'/g)].map(m=>({mission:+m[1],answer:m[2],digit:m[3]}));
  assert.deepEqual(answers,fixture.missions);
  const commands=[...html.matchAll(/<div class="command(?: powershell)?">\s*<code>([\s\S]*?)<\/code>/g)].map(m=>m[1]);
  for(const expected of fixture.commandTexts)assert.ok(commands.includes(expected),'Preserved command: '+expected);
  assert.ok(commands.includes('tasklist /FI "PID eq ZISTENE_PID"'),'Mission 4 PID bridge command added');
});

test('homepage card opens the activity with the original content and a sealed code vault', async () => {
  await home(1440,1050);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await assertDestination();
  const text=await evaluate("document.querySelector('main').textContent.replace(/\\s+/g,' ').trim()");
  const fixture=JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/czos-preservation.json'),'utf8'));
  const normalize=value=>value.replace(/\s+([.,!?;:])/g,'$1');
  for(const block of fixture.textBlocks)assert.ok(normalize(text).includes(normalize(block)),'Preserved content: '+block.slice(0,100));
  assert.equal(await evaluate("document.getElementById('game').hidden"),true);
  assert.equal(await evaluate("document.getElementById('progressPanel').hidden"),true);
  assert.equal(await evaluate("[...document.querySelectorAll('.safe-digit')].map(slot=>slot.textContent).join('')"),'??????');
  await screenshot('czos-desktop');
  await evaluate("document.querySelector('a[href=\"#game\"]').click()");
  assert.equal(await evaluate("document.getElementById('game').hidden"),false,'Mission navigation starts the activity');
});

test('themes, side snow and the layout work at 1440, 768, 375 and 320 pixels', async () => {
  await openActivity();
  assert.equal(await evaluate('document.documentElement.dataset.theme'),'dark');
  assert.equal(await evaluate("document.querySelectorAll('.snow').length"),35);
  assert.equal(await evaluate("[...document.querySelectorAll('.snow-lane')].every(lane=>getComputedStyle(lane).pointerEvents==='none')"),true);
  await evaluate("document.getElementById('themeToggle').click(); document.getElementById('snowToggle').click()");
  assert.equal(await evaluate('document.documentElement.dataset.theme'),'light');
  assert.equal(await evaluate('document.documentElement.dataset.snow'),'off');
  await screenshot('czos-light');
  await cdp('Page.reload');
  await until(()=>evaluate("document.documentElement.dataset.snow==='off'"),'scene restored');
  assert.equal(await evaluate('document.documentElement.dataset.theme'),'light');
  await evaluate("document.getElementById('themeToggle').click(); document.getElementById('snowToggle').click()");
  for(const width of [768,375,320]) {
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'),true,'Hero fits '+width);
    if(width===375)await screenshot('czos-mobile');
    await evaluate("document.querySelectorAll('#briefing details').forEach(item=>item.open=true)");
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'),true,'Briefing fits '+width);
  }
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await cdp('Page.reload');
  await until(()=>evaluate("document.getElementById('snowToggle')?.disabled===true"),'reduced motion respected');
  assert.equal(await evaluate("getComputedStyle(document.getElementById('snowflakes')).display"),'none');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
});

test('empty/wrong answers with explanations, mission map, clipboard and duplicate protection work', async () => {
  await openActivity();
  assert.equal(await evaluate("document.querySelector('.mission-stop[data-mission=\"1\"]').disabled"),false);
  assert.equal(await evaluate("document.querySelector('.mission-stop[data-mission=\"1\"] .stop-status').textContent"),'Pripravená');
  assert.equal(await evaluate("document.querySelector('.mission-stop[data-mission=\"2\"]').disabled"),true);
  assert.equal(await evaluate("document.querySelector('.mission-stop[data-mission=\"2\"] .stop-status').textContent"),'Zamknutá');
  await evaluate("document.querySelector('button[onclick=\"startGame(this)\"]').click()");
  assert.equal(await evaluate("document.getElementById('progressPanel').hidden"),false);
  assert.equal(await evaluate("document.querySelector('button[onclick=\"startGame(this)\"]').textContent"),'Pokračovať v operácii');
  assert.equal(await evaluate("document.getElementById('restartGame').hidden"),false);
  await evaluate("document.querySelector('#mission1 button[onclick^=check]').click()");
  assert.match(await evaluate("document.querySelector('#mission1 .feedback').textContent"),/Najskôr vyber/);
  await evaluate("document.querySelector('input[name=q1][value=a]').checked=true;document.querySelector('#mission1 button[onclick^=check]').click()");
  assert.match(await evaluate("document.querySelector('#mission1 .feedback').textContent"),/hostname zisťuje názov počítača/);
  assert.equal(await evaluate("document.getElementById('mission2').hidden"),true);
  await evaluate("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedCommand=text}}});document.querySelector('#mission1 .copy').click()");
  await until(()=>evaluate("window.copiedCommand==='whoami'"),'command copied');
  await evaluate("document.querySelector('input[name=q1][value=b]').checked=true;document.querySelector('#mission1 button[onclick^=check]').click()");
  assert.equal(await evaluate("document.getElementById('mission2').hidden"),false);
  assert.equal(await evaluate("document.getElementById('lock2').hidden"),true);
  assert.equal(await evaluate("document.querySelector('#mission1 .reward').hidden"),false);
  assert.equal(await evaluate("document.getElementById('progressTrack').getAttribute('aria-valuenow')"),'1');
  assert.equal(await evaluate("document.querySelector('.mission-stop[data-mission=\"1\"] .stop-status').textContent"),'Splnená');
  assert.equal(await evaluate("document.querySelector('.mission-stop[data-mission=\"2\"]').disabled"),false);
  assert.equal(await evaluate("document.querySelector('.mission-stop[data-mission=\"2\"]').getAttribute('aria-current')"),'step');
  assert.equal(await evaluate("document.querySelector('.mission-stop[data-mission=\"3\"]').disabled"),true);
  const buttons=await evaluate("document.querySelectorAll('#mission1 > button').length");
  await evaluate("check(1,'b','2',document.querySelector('#mission1 button[onclick^=check]'))");
  assert.equal(await evaluate("document.querySelectorAll('#mission1 > button').length"),buttons);
  assert.equal(await evaluate("document.getElementById('progressText').textContent"),'1 zo 6 misií');
  await evaluate("document.getElementById('missionMap').scrollIntoView()");
  await screenshot('czos-mission');
});

test('persistence restores progress, validates tampered storage, handles blocked storage and restarts cleanly', async () => {
  await openActivity();
  await evaluate("document.querySelector('button[onclick=\"startGame(this)\"]').click()");
  await evaluate("document.querySelector('input[name=q1][value=b]').checked=true;document.querySelector('#mission1 button[onclick^=check]').click()");
  await evaluate("document.querySelector('input[name=q2][value=a]').checked=true;document.querySelector('#mission2 button[onclick^=check]').click()");
  await cdp('Page.reload');
  await assertDestination();
  assert.equal(await evaluate("document.getElementById('game').hidden"),false);
  assert.equal(await evaluate("document.getElementById('progressText').textContent"),'1 zo 6 misií');
  assert.match(await evaluate("document.querySelector('#mission2 .feedback').textContent"),/Posledná prípona \.pdf/);
  await evaluate("localStorage.setItem('czos-progress-v1',JSON.stringify({version:1,started:true,done:[1,4,6],unlocked:true,current:6,ornaments:[0,1]}))");
  await cdp('Page.reload');
  await assertDestination();
  assert.equal(await evaluate("document.getElementById('progressText').textContent"),'1 zo 6 misií','Non-contiguous progress rejected');
  assert.equal(await evaluate("document.getElementById('victory').hidden"),true,'Tampered unlock rejected');
  assert.equal(await evaluate("document.getElementById('mission3').hidden"),true);
  await evaluate("document.getElementById('themeToggle').click(); document.getElementById('snowToggle').click()");
  await evaluate("window.confirm = () => true; document.getElementById('restartGame').click()");
  assert.equal(await evaluate("document.getElementById('game').hidden"),true);
  assert.equal(await evaluate("document.getElementById('progressText').textContent"),'0 zo 6 misií');
  assert.equal(await evaluate("document.documentElement.dataset.theme"),'light','Theme preserved on restart');
  assert.equal(await evaluate("document.documentElement.dataset.snow"),'off','Snow preserved on restart');
  await evaluate("document.getElementById('themeToggle').click(); document.getElementById('snowToggle').click()");
  await evaluate("const originalSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('blocked'); }; saveProgress(); Storage.prototype.setItem = originalSet;");
  assert.match(await evaluate("document.getElementById('saveStatus').textContent"),/nepovolil uloženie/);
});

test('real downloadable files retain matching A/C hashes and the altered B content', async () => {
  await openActivity();
  const directory=path.join(root,'tmp/czos-review','downloads-'+process.pid);
  fs.mkdirSync(directory,{recursive:true});
  await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:directory});
  for(const letter of ['A','B','C']) {
    await evaluate(`downloadFile('${letter}')`);
    await until(()=>fs.existsSync(path.join(directory,`santa_${letter}.txt`)),'download '+letter);
  }
  const a=fs.readFileSync(path.join(directory,'santa_A.txt'),'utf8');
  const b=fs.readFileSync(path.join(directory,'santa_B.txt'),'utf8');
  const c=fs.readFileSync(path.join(directory,'santa_C.txt'),'utf8');
  assert.equal(a,c);
  assert.notEqual(a,b);
  assert.ok(a.includes('Martin - sluchadla'));
  assert.ok(b.includes('Martin - uhlie'));
});

test('all six missions unlock the clickable Christmas tree gift and downloadable learning report', async () => {
  await openActivity(1440,1050);
  const directory=path.join(root,'tmp/czos-review','downloads-report-'+process.pid);
  fs.mkdirSync(directory,{recursive:true});
  await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:directory});
  await evaluate("unlockGift()");
  assert.match(await evaluate("document.getElementById('finalFeedback').textContent"),/Najskôr splň/);
  await evaluate("document.querySelector('button[onclick=\"startGame(this)\"]').click()");
  const fixture=JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/czos-preservation.json'),'utf8'));
  for(const {mission,answer,digit} of fixture.missions) {
    if(mission===3) {
      assert.deepEqual(await evaluate("[...document.querySelectorAll('#mission3 .command code')].map(code=>code.textContent.trim())"),[
        'tasklist',
        'tasklist /FI "IMAGENAME eq Notepad.exe"',
        'taskkill /PID VLASTNE_PID',
        'tasklist /FI "PID eq VLASTNE_PID"',
      ]);
      // Check the educational command's clipboard text without running taskkill.
      await evaluate("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedTaskkill=text}}}); [...document.querySelectorAll('#mission3 .command')].find(block=>block.querySelector('code').textContent.startsWith('taskkill')).querySelector('.copy').click()");
      await until(()=>evaluate("window.copiedTaskkill==='taskkill /PID VLASTNE_PID'"),'taskkill template copied');
    }
    if(mission===4) {
      const m4Text=await evaluate("document.getElementById('mission4').textContent");
      assert.ok(m4Text.includes('SantaMail.exe'),'Simulated SantaMail.exe present');
      assert.ok(m4Text.includes('tasklist /FI "PID eq ZISTENE_PID"'),'Safe tasklist PID placeholder present');
    }
    await evaluate(`document.querySelector('input[name=q${mission}][value=${answer}]').checked=true;document.querySelector('#mission${mission} button[onclick^=check]').click()`);
    assert.equal(await evaluate(`document.querySelectorAll('.digit')[${mission-1}].textContent`),digit);
    assert.equal(await evaluate(`document.querySelectorAll('.safe-digit')[${mission-1}].textContent`),digit);
    assert.equal(await evaluate("document.getElementById('progressTrack').getAttribute('aria-valuenow')"),String(mission));
  }
  assert.equal(await evaluate("document.getElementById('final').hidden"),false);
  assert.equal(await evaluate("document.getElementById('learningReport').hidden"),false);
  assert.equal(await evaluate("document.getElementById('progress').style.width"),'100%');
  assert.equal(await evaluate("document.getElementById('progressText').textContent"),'6 zo 6 misií');
  await evaluate("document.getElementById('finalCode').value='000000';unlockGift()");
  assert.match(await evaluate("document.getElementById('finalFeedback').textContent"),/Nesprávny kód/);
  assert.equal(await evaluate("document.getElementById('victory').hidden"),true);
  await evaluate("document.getElementById('final').scrollIntoView()");await screenshot('czos-final-lock');
  await evaluate("document.getElementById('finalCode').value='241226';document.getElementById('finalCode').focus()");
  for(const type of ['keyDown','keyUp'])await cdp('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until(()=>evaluate("!document.getElementById('victory').hidden"),'gift unlocked by Enter');
  assert.equal(await evaluate("document.getElementById('final').hidden"),true);
  assert.equal(await evaluate("document.getElementById('vaultStatus').textContent"),'Odomknuté');
  assert.equal(await evaluate("document.querySelector('.gift-vault').classList.contains('is-open')"),true);
  assert.equal(await evaluate("document.querySelectorAll('.ornament').length"),6);
  assert.equal(await evaluate("document.getElementById('ornamentCount').textContent"),'Otvorené ozdoby: 0 zo 6');
  await evaluate("document.querySelectorAll('.ornament')[0].focus()");
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
  await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  assert.equal(await evaluate("document.getElementById('ornamentTitle').textContent"),'Santova správa');
  assert.equal(await evaluate("document.getElementById('ornamentCount').textContent"),'Otvorené ozdoby: 1 zo 6');
  assert.equal(await evaluate("document.querySelectorAll('.ornament')[0].getAttribute('aria-pressed')"),'true');
  assert.equal(await evaluate("document.querySelectorAll('.ornament')[0].dataset.opened"),'true');
  await evaluate("document.getElementById('victory').scrollIntoView()");
  await screenshot('czos-victory');
  for(let i=1;i<6;i++)await evaluate(`document.querySelectorAll('.ornament')[${i}].click()`);
  assert.equal(await evaluate("document.getElementById('ornamentCount').textContent"),'Otvorené ozdoby: 6 zo 6');
  assert.equal(await evaluate("document.getElementById('allOrnaments').hidden"),false);
  await cdp('Page.reload');
  await assertDestination();
  assert.equal(await evaluate("document.getElementById('victory').hidden"),false,'Unlocked tree persists');
  assert.equal(await evaluate("document.getElementById('ornamentCount').textContent"),'Otvorené ozdoby: 6 zo 6');
  assert.equal(await evaluate("document.getElementById('ornamentTitle').textContent"),'Posledná ozdoba','Selected ornament persists');
  await evaluate("document.querySelector('#learningReportForm button[type=submit]').click()");
  assert.equal(await evaluate("document.getElementById('reportStatus').textContent"),'','Empty report rejected');
  await evaluate(`
    const setVal=(id,val)=>{const el=document.getElementById(id);el.value=val;el.dispatchEvent(new Event('input'));};
    setVal('reportName','Tím Sobíci');
    setVal('reportPid','PID jednoznačne označuje každý práve spustený proces.');
    setVal('reportPhishing','Žiada heslo, sľubuje nereálnu výhru a tlačí na čas.');
    setVal('reportHash','Dva súbory s rovnakým hashom majú rovnaký obsah bez úprav.');
  `);
  await cdp('Page.reload');
  await assertDestination();
  assert.equal(await evaluate("document.getElementById('reportName').value"),'Tím Sobíci','Report draft persists');
  await evaluate("document.querySelector('#learningReportForm button[type=submit]').click()");
  await until(()=>fs.existsSync(path.join(directory,'zachran_vianoce_protokol.txt')),'report downloaded');
  const reportText=fs.readFileSync(path.join(directory,'zachran_vianoce_protokol.txt'),'utf8');
  assert.ok(reportText.includes('Tím Sobíci'));
  assert.ok(reportText.includes('Splnené misie: 6/6'));
  assert.ok(reportText.includes('Darček odomknutý: áno'));
  assert.match(await evaluate("document.getElementById('reportStatus').textContent"),/pripravený na stiahnutie/);
  await evaluate("document.getElementById('learningReport').scrollIntoView()");
  await screenshot('czos-report');
  for(const width of [375,320]) {
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:true});
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'),true,'All unlocked missions fit '+width);
    if(width===375){await evaluate("document.getElementById('victory').scrollIntoView()");await screenshot('czos-victory-mobile');}
  }
  assert.deepEqual(pageErrors,[]);
});
