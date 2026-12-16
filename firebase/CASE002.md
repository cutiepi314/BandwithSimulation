# CASE 002: spoločný rebríček

Hra používa verejnú webovú konfiguráciu vianočnej hry v projekte `christmas-it-detective`. CASE 002 má vlastnú kolekciu `aiGoneRogueCase002ScoresV2` a aplikáciu `ai-gone-rogue-case002`. Výsledky sa nemiešajú s vianočnou kolekciou.

Živá kontrola potvrdila funkčné anonymné prihlásenie. Čítanie novej kolekcie server odmietol chybou `permission-denied`; do databázy sa nezapísalo žiadne testovacie skóre. Výsledok kontroly je v `tmp/case002-firebase-live-result.json`.

Na dokončenie pripojenia:

1. Otvor [Firebase projekt](https://console.firebase.google.com/project/christmas-it-detective/firestore) a kartu **Rules / Pravidlá**.
2. Do existujúceho bloku `match /databases/{database}/documents { ... }` vlož celý obsah [case002.rules.snippet](case002.rules.snippet). Existujúci blok pre vianočnú hru ponechaj.
3. Publikuj zlúčené pravidlá a v hre stlač **Obnoviť rebríček**. Správne načítanie označí text „Spoločný rebríček CASE 002 · Firebase“.

Snippet je vložiteľný blok, nie náhrada celého súboru pravidiel. Povoľuje používateľovi zápis len do vlastného dokumentu, kontroluje hodnoty a vzorec skóre. Poradie zohľadňuje skóre, čas aj počet nápovied. Publikovanie vzdialených pravidiel vyžaduje oprávnenie správcu projektu; v tejto úlohe boli pripravené lokálne.

Dokončený výsledok sa ukladá do lokálneho rebríčka desaťmisiovej verzie. Na Firebase sa publikuje až po stlačení **Zverejniť výsledok CASE 002**. Vyšetrovací protokol zostáva lokálny a nepublikuje sa. Pri chybe čítania alebo zápisu hra zobrazí správu a zachová lokálne výsledky.

HTML aj Bash skript sú samostatné kópie v koreňovom priečinku projektu. Vložený a samostatný Bash skript sú identické a vytvárajú prípad v aktuálnom pracovnom priečinku s priezviskom. Desaťmisiová verzia obsahuje nové dôkazy o NOVA, oprávneniach a aktualizáciách, nepriamu investorovú komunikáciu a záverečný audit. Zdrojové prílohy v Downloads ostali nezmenené.

Testy prehliadača a zachovania pôvodných dát:

```powershell
node --test --test-concurrency=1 tests/case002-evidence.test.cjs tests/case002.test.cjs
```

Bežné testy blokujú externé HTTPS a nemôžu zapisovať do Firebase. Overujú aj úspešné publikovanie a zachovanie najlepšieho výsledku proti simulovanému Firestore.

Samostatná živá kontrola testuje anonymné prihlásenie a obmedzené čítanie rebríčka bez publikovania skóre:

```powershell
node scripts/check-case002-firebase.cjs
```

Desaťmisiová verzia používa samostatné uloženie `ai-gone-rogue-case002-v2` a kolekciu s príponou V2. Pôvodný deväťmisiový postup ani výsledky sa neprepisujú a nemiešajú sa s novým rebríčkom. Maximum je 30 nápovied.
