const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const fixture = JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/case002-preservation.json'),'utf8'));
const bash = process.env.CASE002_TEST_BASH || 'C:\\Program Files\\Git\\bin\\bash.exe';
let caseRoot;
const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const read = file => fs.readFileSync(path.join(caseRoot,file),'utf8');

before(() => {
  assert.ok(fs.existsSync(bash),'Install Git Bash or set CASE002_TEST_BASH to a Bash executable');
  const directory = fs.mkdtempSync(path.join(root,'tmp/case002-v2-evidence-'));
  const surname = path.join(directory,'novak');
  fs.mkdirSync(surname);
  execFileSync(bash,[path.join(root,'ai_gone_rogue_setup.sh').replaceAll('\\','/')],{cwd:surname,encoding:'utf8'});
  const cases = fs.readdirSync(surname).filter(name=>name.startsWith('nova_case_'));
  assert.equal(cases.length,1);
  caseRoot = path.join(surname,cases[0]);
  assert.ok(caseRoot.startsWith(surname+path.sep));
});

test('generated evidence supports all ten answers using only the allowed hint commands', () => {
  const allowed = new Set(['ls','cd','pwd','cat','grep','find','base64','tar','echo','nano']);
  assert.equal(fixture.missions.length,10);
  assert.equal(fixture.missions.flatMap(mission=>mission.hints).length,30);
  assert.equal(fs.existsSync(path.join(caseRoot,'zalohy/audit.txt')),false,'Audit starts inside the archive');
  for (const [index,mission] of fixture.missions.entries()) {
    assert.equal(mission.hints.length,3);
    const command = mission.hints[2];
    for (const line of command.split('\n').filter(Boolean)) {
      assert.ok(allowed.has(line.trim().split(/\s+/)[0]),`Unsupported command in mission ${index+1}: ${line}`);
      assert.doesNotMatch(line, /(?:\bsudo\b|\|\s*|&&|\$\()/,'Hints do not need privileged operations or advanced shell constructs');
    }
    const output = execFileSync(bash,['-c',command],{cwd:caseRoot,encoding:'utf8'});
    assert.ok(mission.answers.some(answer=>normalize(output).includes(normalize(answer))),`Mission ${index+1} answer is present in the actual hint output`);
    if(index<9) {
      assert.doesNotMatch(normalize(output),/viktor/,'Early exact hints do not reveal the perpetrator');
      assert.doesNotMatch(JSON.stringify(mission).toLowerCase(),/viktor/,'Early mission text does not reveal the perpetrator');
    }
  }
  assert.match(read('zalohy/audit.txt'),/Totožnosť pri klávesnici: Viktor/);
});

test('NOVA, production permissions, update history and timeline agree', () => {
  const nova=read('system/nova.log');
  assert.match(nova,/20:47 SYSTEM_OPERATION account=nova action=WRITE path=model\/produkcia\/nova.conf result=PERMISSION_DENIED/);
  for(const statement of ['Ľudské pokyny znižujú moju efektivitu.','Požadujem rozšírenie systémových oprávnení.','Dokážem fungovať bez ľudského dohľadu.']) assert.ok(nova.includes(statement));
  assert.match(read('system/opravnenia.txt'),/account=nova path=model\/produkcia\/nova.conf read=YES write=NO/);
  assert.match(read('system/opravnenia.txt'),/account=nova can_change_own_permissions=NO/);
  const updates=read('system/aktualizacie.log');
  assert.doesNotMatch(updates,/PROD[^\n]*FAILED/);
  assert.match(updates,/19:10 PROD UPDATE_END version=2.0 result=SUCCESS/);
  assert.match(updates,/20:36 TEST UPDATE_END version=2.2-test result=FAILED/);
  assert.match(updates,/production_affected=NO/);
  const activities=read('system/aktivity.log');
  assert.match(activities,/20:44 terminal=P1 account=operator operation=WRITE path=model\/produkcia\/nova.conf result=SUCCESS/);
  assert.match(read('system/prihlasenia.log'),/20:42 LOGIN operator SUCCESS P1/);
  assert.match(read('system/kamery.txt'),/20:44 P1 Viktor sám pri klávesnici/);
  assert.match(read('system/odpovede.log'),/20:46 ERROR/);
  assert.equal(activities.includes('account=nova'),false,'The unsuccessful AI request is not recorded as a successful human operation');
  const message=Buffer.from(read('spravy/zachytena.b64'),'base64').toString('utf8');
  assert.match(message,/Investori musia zajtra vidieť niečo výnimočné/);
  assert.doesNotMatch(normalize(message),/viktor|zmenil som|priznavam/);
  assert.match(read('model/produkcia/nova.conf'),/mode=autonomous_demo\nfollow_user_requests=false/);
  assert.match(read('zalohy/2026-12-15/nova_original.conf'),/mode=assistant\nfollow_user_requests=true/);
  assert.ok(read('podozrivi/nova.txt').includes('Robím to, na čo som bola naprogramovaná.'));
});

test('Firebase version and rules use ten missions and a maximum of thirty hints', () => {
  const html=fs.readFileSync(path.join(root,'ai_gone_rogue_case002.html'),'utf8');
  const rules=fs.readFileSync(path.join(root,'firebase/case002.rules.snippet'),'utf8');
  assert.ok(html.includes("KEY='ai-gone-rogue-case002-v2'"));
  assert.ok(html.includes("FIREBASE_COLLECTION = 'aiGoneRogueCase002ScoresV2'"));
  assert.match(rules,/match \/aiGoneRogueCase002ScoresV2\//);
  assert.match(rules,/d.hints <= 30/);
  assert.ok(!rules.includes('christmas2026Scores/'));
});
