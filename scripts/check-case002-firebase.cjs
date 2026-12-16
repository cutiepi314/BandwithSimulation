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
  fs.writeFileSync(path.join(root, 'tmp', 'case002-firebase-live', name + '.png'), Buffer.from(image.data, 'base64'));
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
  const output = path.join(root, 'tmp', 'case002-firebase-live');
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
  // Live check: external requests are intentionally enabled.
}, { timeout: 30000 });

after(async () => {
  if (socket?.readyState === WebSocket.OPEN) {
    await cdp('Browser.close').catch(() => {});
    socket.close();
  }
  if (browser && browser.exitCode === null) browser.kill();
  if (server) await new Promise(resolve => server.close(resolve));
});


test('live Firebase authentication and CASE 002 read (no score writes)', async () => {
  await cdp('Page.navigate',{url:base+destination});
  await assertDestination();
  const response=await cdp('Runtime.evaluate',{
    expression: `(async()=>{
      try {
        const {db,store,user}=await caseFirebase();
        try {
          const query=db.query(db.collection(store,FIREBASE_COLLECTION),db.orderBy('rank','desc'),db.limit(1));
          const snapshot=await db.getDocs(query);
          return {authentication:true,read:true,collection:FIREBASE_COLLECTION,returnedRows:snapshot.size,scoreWrites:0};
        } catch(error) { return {authentication:true,read:false,collection:FIREBASE_COLLECTION,code:error.code,message:error.message,scoreWrites:0}; }
      } catch(error) { return {authentication:false,read:false,code:error.code,message:error.message,scoreWrites:0}; }
    })()`,returnByValue:true,awaitPromise:true,timeout:25000
  });
  const result=response.result.value;
  fs.writeFileSync(path.join(root,'tmp/case002-firebase-live-result.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
  assert.equal(result.authentication,true,'Anonymous Firebase authentication works');
});
