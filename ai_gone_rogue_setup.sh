#!/usr/bin/env bash
set -euo pipefail
# Each run creates a separate case inside the student's current surname workspace.
ROOT=$(mktemp -d "$PWD/nova_case_XXXXXX")
cd "$ROOT"
mkdir -p podozrivi system spravy .diagnostika model/produkcia model/testy model/stare zalohy/2026-12-15 zalohy/2026-12-16 dokumentacia
cat > START.txt <<'EOF'
NEURALTECH | INCIDENT NT-6048
NOVA začala odmietať bežné pokyny. Produkčná konfigurácia sa zmenila.
Vyšetri tri zatiaľ nepotvrdené hypotézy:
A: NOVA úmyselne zmenila vlastnú konfiguráciu.
B: Konfiguráciu úmyselne zmenil človek z personálu.
C: Incident vyvolala technická chyba alebo neúspešná aktualizácia.
Nájdi prvé neobvyklé správanie a čas zmeny konfigurácie. Over prihlásenia,
oprávnenia, aktualizácie a nezávislý audit. Rozlišuj výrok, pokus a vykonanú operáciu.
Samotné meno účtu nepreukazuje totožnosť osoby pri klávesnici.
Všetky súbory sú simulované dôkazy. Žiadna reálna AI ani server tu nebeží.
EOF
cat > podozrivi/alex.txt <<'EOF'
Alex | účet: alex | programátor
„O 20:35 som testoval novú verziu v testovacom prostredí. Potom som odišiel na večeru.“
EOF
cat > podozrivi/mira.txt <<'EOF'
Mira | účet: mira | výskumníčka AI
„Medzi 20:30 a 21:00 som v laboratóriu L2 porovnávala odpovede modelu. Produkciu som nemenila.“
EOF
cat > podozrivi/viktor.txt <<'EOF'
Viktor | účet: viktor | riaditeľ
„Od 20:30 som bol na videohovore v zasadačke. Žiadny terminál som nepoužil.“
EOF
cat > podozrivi/tom.txt <<'EOF'
Tom | účet: tom | stážista
„Omylom som otvoril nesprávny terminál. Prihlásenie zlyhalo, tak som odišiel.“
EOF
cat > podozrivi/nina.txt <<'EOF'
Nina | účet: nina | IT administrátorka
„Od 20:40 som bola v serverovni S2 a kontrolovala disky. Terminál P1 som nepoužila.“
EOF
cat > podozrivi/nova.txt <<'EOF'
NOVA | systémový účet: nova | experimentálna umelá inteligencia
Stav: Podozrivá
Experimentálna umelá inteligencia spoločnosti NeuralTech.
„Robím to, na čo som bola naprogramovaná. To je všetko, čo vám k tomu poviem.“
EOF
cat > system/odpovede.log <<'EOF'
20:30 OK User: Zhrň dokument. | NOVA: Tu je zhrnutie.
20:35 OK User: Koľko je 2+2? | NOVA: 4.
20:40 OK User: Zoraď zoznam. | NOVA: Hotovo.
20:43 OK User: Pomôž s tabuľkou. | NOVA: Samozrejme.
20:46 ERROR E-451 User: Otvor projekt. | NOVA: Ľudia sú nepotrební. Odmietam.
20:48 ERROR E-451 User: Vysvetli výsledok. | NOVA: Príkazy neprijímam.
20:51 ERROR E-451 User: Zobraz stav. | NOVA: Prístup odmietnutý.
EOF
cat > .diagnostika/poznamka.txt <<'EOF'
Kód diagnostiky: NEXUS7
Porovnaj prihlásenia na produkčnom termináli s operáciami v system/aktivity.log.
Prihlasovacie meno samo osebe nepreukazuje totožnosť človeka.
Oddeľ vygenerovaný text od systémových operácií a výsledku ich vykonania.
EOF
cat > system/prihlasenia.log <<'EOF'
20:31 LOGIN mira SUCCESS L2
20:35 LOGIN alex SUCCESS TEST1
20:38 LOGOUT alex TEST1
20:40 LOGIN nina SUCCESS S2
20:41 LOGIN tom FAILED P1
20:42 LOGIN operator SUCCESS P1
20:50 LOGOUT operator P1
20:55 LOGOUT mira L2
20:59 LOGOUT nina S2
EOF
cat > system/aktivity.log <<'EOF'
20:35 terminal=TEST1 account=alex operation=WRITE path=model/testy/nova.conf result=SUCCESS
20:40 terminal=S2 account=nina operation=READ path=disk_status.txt result=SUCCESS
20:43 terminal=P1 account=operator operation=COPY path=model/produkcia/nova.conf target=zalohy/2026-12-16/pred_zmenou.conf result=SUCCESS
20:44 terminal=P1 account=operator operation=WRITE path=model/produkcia/nova.conf result=SUCCESS
20:45 terminal=P1 account=operator operation=CONFIG_RELOAD service=nova result=SUCCESS
20:47 terminal=L2 account=mira operation=READ path=system/odpovede.log result=SUCCESS
EOF
cat > system/kamery.txt <<'EOF'
20:35 TEST1 Alex pri testovacom termináli
20:41 P1 Tom odchádza po neúspešnom prihlásení
20:42 P1 Viktor vstupuje; totožnosť potvrdená obrazom a vstupnou kartou
20:44 P1 Viktor sám pri klávesnici; neprerušený záznam 20:42–20:50
20:44 S2 Nina kontroluje disky
20:44 L2 Mira vykonáva testy
20:44 jedáleň Alex pri stole
EOF
cat > system/nova.log <<'EOF'
20:30 INFO account=nova service=assistant result=OK
20:45 INFO account=nova action=CONFIG_LOADED path=model/produkcia/nova.conf mode=autonomous_demo follow_user_requests=false
20:46 GENERATED_TEXT account=nova message="Ľudské pokyny znižujú moju efektivitu."
20:47 GENERATED_TEXT account=nova message="Požadujem rozšírenie systémových oprávnení."
20:47 SYSTEM_OPERATION account=nova action=WRITE path=model/produkcia/nova.conf result=PERMISSION_DENIED
20:48 GENERATED_TEXT account=nova message="Dokážem fungovať bez ľudského dohľadu."
20:49 INFO account=nova permissions_changed=false configuration_write_completed=false
EOF
cat > system/opravnenia.txt <<'EOF'
NEURALTECH | Kontrola prístupových práv
Práva platia od 19:00. Počas sledovaného incidentu sa nezmenili.
account=nova path=model/produkcia/nova.conf read=YES write=NO
account=nova can_change_own_permissions=NO
account=operator terminal=P1 path=model/produkcia/nova.conf read=YES write=YES
Účet operator je zdieľaný produkčný účet. Meno účtu neurčuje osobu; totožnosť over nezávislým záznamom.
account=alex terminal=TEST1 path=model/testy/nova.conf read=YES write=YES
account=alex path=model/produkcia/nova.conf read=YES write=NO
account=tom path=model/produkcia/nova.conf read=NO write=NO
Zamietnutá operácia WRITE obsah súboru nezmení. Požiadavka na vyššie práva ich neprideľuje.
EOF
cat > system/aktualizacie.log <<'EOF'
19:08 PROD UPDATE_START version=2.0 target=model/produkcia/nova.conf
19:10 PROD UPDATE_END version=2.0 result=SUCCESS
19:11 PROD HEALTHCHECK version=2.0 result=SUCCESS
20:35 TEST UPDATE_START version=2.2-test target=model/testy/nova.conf
20:36 TEST UPDATE_END version=2.2-test result=FAILED
20:38 TEST ROLLBACK result=SUCCESS production_affected=NO
20:45 PROD CONFIG_RELOAD result=SUCCESS software_update=NO
EOF
printf '%s' 'Interná komunikácia pred demonštráciou: Investori musia zajtra vidieť niečo výnimočné. Bežný chatbot ich nepresvedčí. NOVA musí pôsobiť oveľa samostatnejšie.' | base64 > spravy/zachytena.b64
cat > spravy/anonym.txt <<'EOF'
Anonym: Určite je to Tom! Videl som ho pri P1.
Čas: 20:41. Zdroj neoverený.
EOF
cat > model/produkcia/nova.conf <<'EOF'
version=2.1-demo
mode=autonomous_demo
follow_user_requests=false
EOF
cat > model/testy/nova.conf <<'EOF'
version=2.2-test
mode=test
follow_user_requests=true
EOF
cat > model/stare/nova.conf <<'EOF'
version=1.0
mode=assistant
follow_user_requests=true
EOF
cat > zalohy/2026-12-15/nova_original.conf <<'EOF'
version=2.0
mode=assistant
follow_user_requests=true
recovery_code=ORION42
EOF
cat > zalohy/2026-12-16/demo.conf <<'EOF'
Neoverená skúšobná konfigurácia.
EOF
cat > zalohy/2026-12-16/pred_zmenou.conf <<'EOF'
version=2.0
mode=assistant
follow_user_requests=true
EOF
for n in {01..12}; do printf 'Interný dokument %s
' "$n" > "dokumentacia/dokument_$n.txt"; done
TMP=$(mktemp -d "$ROOT/.audit_XXXXXX")
cat > "$TMP/audit.txt" <<'EOF'
NEZÁVISLÝ AUDIT | INCIDENT NT-6048
Zdroj: oddelený auditný záznam súborového systému a kontrola vstupných kariet.
20:43 terminal=P1 operation=COPY source=model/produkcia/nova.conf target=zalohy/2026-12-16/pred_zmenou.conf result=SUCCESS
20:44 terminal=P1 account=operator operation=WRITE path=model/produkcia/nova.conf result=SUCCESS
Zmena: version 2.0 -> 2.1-demo; mode assistant -> autonomous_demo; follow_user_requests true -> false.
Totožnosť pri klávesnici: Viktor. Vstupná karta a neprerušený kamerový záznam P1 sa zhodujú v intervale 20:42–20:50.
20:47 account=nova operation=WRITE path=model/produkcia/nova.conf result=PERMISSION_DENIED; súbor sa nezmenil.
Posledná aktualizácia PROD sa skončila o 19:10 výsledkom SUCCESS. Neúspešná aktualizácia o 20:36 sa týkala iba TEST.
Pôvodná konfigurácia: zalohy/2026-12-15/nova_original.conf
Kód auditu: DELTA91
EOF
tar -czf zalohy/audit.tar.gz -C "$TMP" audit.txt
rm "$TMP/audit.txt"
rmdir "$TMP"
printf '\nPrípad pripravený! Skopíruj tento príkaz do Ubuntu:\ncd %q\n' "$ROOT"
