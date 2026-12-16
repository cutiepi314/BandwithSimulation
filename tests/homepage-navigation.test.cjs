// Run: node --test tests/homepage-navigation.test.cjs
// Requires Node.js 22+ and Microsoft Edge on Windows; no npm packages needed.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const destination = '/vianocna_it_detektivka_firebase.html';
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
  await until(() => evaluate(`location.pathname === ${JSON.stringify(destination)} && document.querySelectorAll('#missions > section').length === 9`), 'detective game initialized');
  assert.match(await evaluate('document.title'), /Kto ukradol Vianoce/);
  assert.match(await evaluate("document.querySelector('h1').textContent"), /Kto ukradol\s*Vianoce/);
  assert.equal(await evaluate("document.getElementById('startPanel').classList.contains('hidden')"), false);
  assert.equal(await evaluate("document.getElementById('nickname').required"), true);
  assert.deepEqual(pageErrors, [], 'No uncaught JavaScript errors during navigation');
}

async function screenshot(name) {
  if (process.env.DETECTIVE_SCREENSHOTS !== '1') return;
  await new Promise(resolve => setTimeout(resolve, 250));
  const image = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(root, 'tmp', 'homepage-navigation', name + '.png'), Buffer.from(image.data, 'base64'));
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
  const output = path.join(root, 'tmp', 'homepage-navigation');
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

test('desktop: the visible Christmas card opens the initialized detective game', async () => {
  await home();
  assert.match(await evaluate(`document.querySelector(${JSON.stringify(selector)}).innerText`), /Vianočná IT detektívka/);
  const point = await evaluate(`(() => {
    const card = document.querySelector(${JSON.stringify(selector)});
    const bounds = card.getBoundingClientRect();
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2,
      visible: bounds.width > 0 && bounds.top >= 0 && bounds.bottom <= innerHeight };
  })()`);
  assert.equal(point.visible, true, 'Card is visible without scrolling');
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await assertDestination();
});

test('mobile: the card fits a 375px screen and opens by touch', async () => {
  await home(375, 812);
  assert.equal(await evaluate(`(() => {
    const card = document.querySelector(${JSON.stringify(selector)});
    const bounds = card.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= innerWidth &&
      document.documentElement.scrollWidth <= innerWidth &&
      card.querySelector('.title').scrollWidth <= card.querySelector('.text').clientWidth;
  })()`), true, 'Card and title fit without horizontal overflow');
  const point = await evaluate(`(() => {
    const card = document.querySelector(${JSON.stringify(selector)});
    card.scrollIntoView({ block: 'center' });
    const bounds = card.getBoundingClientRect();
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  })()`);
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await assertDestination();
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
});

test('keyboard: Tab reaches the card and Enter opens the detective game', async () => {
  await home();
  await evaluate("document.querySelector('a.featured').focus()");
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.equal(await evaluate('document.activeElement.getAttribute("href")'), destination);
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await assertDestination();
});

test('briefcase: commands expand by keyboard, fit mobile and do not charge hints', async () => {
  await home(375, 812);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await assertDestination();
  assert.equal(await evaluate("document.querySelector('#detective-briefcase details').open"), false);
  assert.equal(await evaluate("document.querySelectorAll('#detective-briefcase .command-entry').length"), 8);
  assert.match(await evaluate("document.getElementById('orientation').textContent"), /tree -a -L 3/);
  assert.match(await evaluate("document.getElementById('orientation').textContent"), /find \. -maxdepth 3 -print/);
  await evaluate("document.querySelector('#detective-briefcase summary').focus()");
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await cdp('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await until(() => evaluate("document.querySelector('#detective-briefcase details').open"), 'briefcase opened with Enter');
  assert.equal(await evaluate("document.querySelector('#detective-briefcase details').open"), true);
  for (let index = 0; index < 8; index++) {
    await evaluate(`document.querySelectorAll('#detective-briefcase .command-entry summary')[${index}].click()`);
    assert.equal(await evaluate(`document.querySelectorAll('#detective-briefcase .command-entry')[${index}].open`), true);
  }
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'Expanded command examples fit a mobile screen');
  assert.equal(await evaluate("document.getElementById('hintStatus').textContent"), 'Nápovedy: 0');
  assert.equal(await evaluate("document.getElementById('timer').textContent"), '00:00');
  assert.equal(await evaluate("document.getElementById('startPanel').classList.contains('hidden')"), false);
  assert.deepEqual(pageErrors, []);
});

test('dossier design: navigation targets, readable portraits and responsive layout', async () => {
  await home(1440, 1100);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await assertDestination();
  assert.equal(await evaluate("[...document.querySelectorAll('.nav-links a, .cover-actions a')].every(a => document.querySelector(a.getAttribute('href')))"), true);
  await until(() => evaluate("[...document.querySelectorAll('.suspect img')].every(img => img.complete && img.naturalWidth > 0)"), 'five portraits decoded');
  assert.equal(await evaluate("document.querySelectorAll('.suspect img').length"), 5);
  await screenshot('detective-desktop');
  await evaluate("document.getElementById('preparation').scrollIntoView()");
  await screenshot('detective-preparation');
  for (const width of [768, 375, 320]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `No page overflow at ${width}px`);
    assert.equal(await evaluate("[...document.querySelectorAll('.suspect img')].every(img => img.getBoundingClientRect().width > 90)"), true, `Portraits remain readable at ${width}px`);
    if (width === 375) {
      await evaluate('window.scrollTo(0, 0)');
      await screenshot('detective-mobile');
      await evaluate("document.getElementById('case-file').scrollIntoView()");
      await screenshot('detective-mobile-suspects');
    }
  }
  await evaluate("document.querySelector('.suspect summary').click()");
  assert.equal(await evaluate("document.querySelector('.suspect').open"), true);
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  await evaluate("document.querySelector('#detective-briefcase .briefcase').open = true; document.querySelectorAll('.command-entry')[3].open = true; document.getElementById('detective-briefcase').scrollIntoView()");
  await screenshot('detective-mobile-toolkit');
});

test('night shift: theme and snow persist, and the physical case opens on mobile', async () => {
  await home(1440, 1100);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await assertDestination();
  assert.equal(await evaluate('document.documentElement.dataset.theme'), 'dark');
  assert.equal(await evaluate("getComputedStyle(document.documentElement).colorScheme"), 'dark');
  assert.equal(await evaluate("document.querySelectorAll('.snowflake').length"), 32);
  assert.equal(await evaluate("[...document.querySelectorAll('.snowbank')].every(bank => getComputedStyle(bank).pointerEvents === 'none' && bank.getAttribute('aria-hidden') === 'true')"), true);
  assert.equal(await evaluate(`(() => {
    const cover = document.querySelector('.case-cover').getBoundingClientRect();
    return document.querySelector('.snowbank.left').getBoundingClientRect().right <= cover.left &&
      document.querySelector('.snowbank.right').getBoundingClientRect().left >= cover.right;
  })()`), true, 'Snow is confined to the side gutters');
  assert.equal(await evaluate("document.querySelector('.snowflake').getAnimations().some(animation => animation.playState === 'running')"), true, 'Snow is falling');
  assert.equal(await evaluate("document.querySelectorAll('.case-handle').length"), 1);
  assert.equal(await evaluate("document.querySelectorAll('.case-latch').length"), 2);
  assert.equal(await evaluate("document.querySelectorAll('.case-corner').length"), 4);
  await evaluate("document.getElementById('detective-briefcase').scrollIntoView()");
  await screenshot('detective-dark-briefcase-closed');
  await evaluate("document.querySelector('.briefcase > summary').click()");
  assert.equal(await evaluate("document.querySelector('.briefcase').open"), true);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.case-contents')).display"), 'grid');
  await screenshot('detective-dark-briefcase-open');
  await evaluate("document.getElementById('themeToggle').click()");
  assert.equal(await evaluate('document.documentElement.dataset.theme'), 'light');
  assert.equal(await evaluate("getComputedStyle(document.documentElement).colorScheme"), 'light');
  await evaluate('window.scrollTo(0, 0)');
  await screenshot('detective-light-desktop');
  await evaluate("document.getElementById('snowToggle').click()");
  assert.equal(await evaluate('document.documentElement.dataset.snow'), 'off');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.snowbank')).display"), 'none');
  await cdp('Page.reload');
  await until(() => evaluate("!!document.getElementById('snowToggle') && document.querySelectorAll('.snowflake').length === 32"), 'scene restored');
  assert.equal(await evaluate('document.documentElement.dataset.theme'), 'light');
  assert.equal(await evaluate('document.documentElement.dataset.snow'), 'off');
  await evaluate("document.getElementById('themeToggle').click(); document.getElementById('snowToggle').click()");
  assert.equal(await evaluate('document.documentElement.dataset.snow'), 'on');
  assert.equal(await evaluate('document.documentElement.dataset.theme'), 'dark');
  for (const width of [375, 320]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: true });
    await evaluate("document.getElementById('detective-briefcase').scrollIntoView()");
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `Closed case fits ${width}px`);
    if (width === 375) await screenshot('detective-dark-mobile-case');
    await evaluate("document.querySelector('.briefcase > summary').click(); document.querySelectorAll('.command-entry').forEach(entry => entry.open = true)");
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `Open case fits ${width}px`);
    await evaluate("document.querySelector('.briefcase > summary').click()");
  }
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await until(() => evaluate('document.documentElement.dataset.snow === "off"'), 'snow respects reduced motion');
  assert.equal(await evaluate("document.getElementById('snowToggle').disabled"), true);
  assert.equal(await evaluate("[...document.querySelectorAll('.snowflake')].every(flake => getComputedStyle(flake).animationName === 'none')"), true);
  await cdp('Emulation.setEmulatedMedia', { features: [] });
  await until(() => evaluate('document.documentElement.dataset.snow === "on"'), 'snow restored after reduced motion');
  assert.deepEqual(pageErrors, []);
});

test('scene controls still work when browser storage is blocked', async () => {
  const injection = await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: "Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('Storage blocked', 'SecurityError'); } });",
  });
  try {
    await cdp('Page.navigate', { url: base + destination });
    await assertDestination();
    assert.equal(await evaluate('document.documentElement.dataset.theme'), 'dark');
    await evaluate("document.getElementById('themeToggle').click()");
    assert.equal(await evaluate('document.documentElement.dataset.theme'), 'light');
    await evaluate("document.getElementById('snowToggle').click()");
    assert.equal(await evaluate('document.documentElement.dataset.snow'), 'off');
    await evaluate("document.getElementById('snowToggle').click()");
    assert.equal(await evaluate('document.documentElement.dataset.snow'), 'on');
    assert.deepEqual(pageErrors, []);
  } finally {
    await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: injection.identifier });
  }
});

test('gameplay after redesign: start, hint, wrong answer, solve, resume and report', async () => {
  await home(1440, 1000);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await assertDestination();
  await evaluate("document.getElementById('nickname').value = 'TestovaciElf'; document.getElementById('startForm').requestSubmit()");
  assert.equal(await evaluate("document.getElementById('startPanel').classList.contains('hidden')"), true);
  assert.equal(await evaluate("document.querySelectorAll('.mission:not(.locked):not(.solved)').length"), 1);
  await evaluate("document.querySelector('#mission-0 .inside > button').click()");
  assert.equal(await evaluate("document.getElementById('hintStatus').textContent"), 'Nápovedy: 1');
  assert.equal(await evaluate("document.querySelectorAll('#mission-0 .hint').length"), 1);
  await evaluate("document.getElementById('answer-0').value = 'nespravna'; document.querySelector('#mission-0 form').requestSubmit()");
  assert.match(await evaluate("document.querySelector('#mission-0 .feedback').textContent"), /nesedí/);
  await evaluate("document.getElementById('mission-0').scrollIntoView()");
  await screenshot('detective-active-mission');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 900, deviceScaleFactor: 1, mobile: true });
  await evaluate("document.getElementById('mission-0').scrollIntoView()");
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'Active mission fits mobile');
  await screenshot('detective-mobile-mission');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  const answers = ['2412', 'sneh24', 'kevin', '22:23', 'kevin', 'dovolenka', 'hviezda26', 'sob123', 'grinch'];
  for (let index = 0; index < answers.length; index++) {
    await evaluate(`document.getElementById('answer-${index}').value = ${JSON.stringify(answers[index])}; document.querySelector('#mission-${index} form').requestSubmit()`);
    assert.equal(await evaluate(`document.getElementById('mission-${index}').classList.contains('solved')`), true);
  }
  assert.equal(await evaluate("document.getElementById('resultPanel').classList.contains('hidden')"), false);
  assert.equal(await evaluate("document.getElementById('report').classList.contains('hidden')"), false);
  assert.equal(await evaluate("document.querySelector('[role=progressbar]').getAttribute('aria-valuenow')"), '9');
  assert.match(await evaluate("document.getElementById('resultName').textContent"), /TestovaciElf/);
  await evaluate("document.getElementById('resultPanel').scrollIntoView()");
  await screenshot('detective-result');
  await evaluate("document.getElementById('student').value = 'Test Student'; document.getElementById('student').dispatchEvent(new Event('input'))");
  await cdp('Page.reload');
  await until(() => evaluate("document.querySelectorAll('.mission.solved').length === 9"), 'completed game restored');
  assert.equal(await evaluate("document.getElementById('student').value"), 'Test Student');
  assert.equal(await evaluate("document.getElementById('hintStatus').textContent"), 'Nápovedy: 1');
  assert.deepEqual(pageErrors, []);
});
