# Interface « Poste de travail » (Option B) — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remplacer la page unique actuelle par l'interface Option B (navigation latérale, trois vues, tableau avec statut par ligne) sans changer le format TXT, le PDF, la validation ni les tests existants.

**Architecture:** `index.html` et `style.css` sont réécrits ; `app.js` garde toute sa logique métier et reçoit quatre greffes : un routeur de vues, le marquage des lignes à partir des messages « Ligne N – », des compteurs étendus, et l'état vide. Les identifiants DOM utilisés par les tests sont conservés ; les tests gagnent un helper de navigation.

**Tech Stack:** HTML, CSS (variables pour le mode sombre), JS vanilla, polices IBM Plex embarquées, Playwright (tests existants).

**Spec:** `docs/superpowers/specs/2026-12-22-interface-option-b-design.md`

## Global Constraints

- Aucun changement dans `buildCPA`, `validateHeader`, `validateRow`, `validateAll`, `breakdown`, `exportBorderauPDF`, `saveSettings`, `loadSettings`.
- Identifiants DOM conservés : `compte societe adresseSociete emailSociete rcSociete nifSociete artSociete nisSociete reference dateVirement excelFile dropZone employeeTable historyTable previewBtn previewCard previewText generateBtn pdfBtn clearBtn errorsCard errorsList errorsCount warningsCard warningsList warningsCount saveSettingsBtn resetSettingsBtn settingsStatus logoFile logoPreview removeLogoBtn downloadTemplateBtn clearHistoryBtn searchInput themeToggle companyLogo nbEmployes montantTotal`.
- Aucune donnée d'entreprise dans le dépôt (la vérification 5 des tests le contrôle).
- Couleurs : action principale et menu actif `#0F4C81` ; erreur `#C8102E` ; avertissement `#E08A00` ; conforme `#1E7F4F` ; fond de la navigation `#1B2733`.
- Polices : IBM Plex Sans 400/500/600 et IBM Plex Mono 400/500, fichiers woff2 sous `vendor/fonts/`, repli `system-ui` / `Consolas, monospace`.
- Pas d'emoji dans l'interface ; icônes SVG inline.
- Le bouton Générer n'est jamais réellement `disabled` : il porte `aria-disabled="true"` quand des erreurs existent, et le clic déclenche toujours l'alerte actuelle (les tests cliquent dessus et attendent l'alerte).
- Numérotation : les messages de validation disent « Ligne N – » avec N = indice du bénéficiaire + 2 (ligne Excel).

## Review Focus

1. Filtre de recherche actif avec des lignes en erreur : le statut doit suivre le bénéficiaire, pas sa position dans le tableau filtré. Test en tâche 4.
2. Tri d'une colonne après import : la validation (donc les numéros de ligne et les statuts) doit être recalculée dans le nouvel ordre. Test en tâche 4.
3. « Voir » dans l'historique depuis la vue Historique : l'application doit revenir sur la vue Nouvelle remise et montrer l'aperçu, sinon rien ne semble se passer. Test en tâche 4.
4. Rechargement de la page avec des paramètres enregistrés et aucun fichier : état vide (zone de dépôt visible, tableau masqué), compteurs à zéro, nom de fichier VIRM calculé. Test en tâche 4.
5. Largeur 1024 px : aucune barre de défilement horizontale sur la page, le tableau défile dans son cadre. Vérification par capture en tâche 5.

---

### Task 1 : Tests — navigation par vues et nouvelles assertions

**Files:**
- Modify: `tests/format.test.js`

**Interfaces:**
- Produces: le contrat DOM que les tâches 3 et 4 doivent satisfaire :
  - `#mainNav a[data-view="remise"|"historique"|"identite"]` ; la vue active est `section#view-<nom>` visible, les deux autres masquées.
  - `#employeeTable tbody tr[data-status="ok"|"warning"|"error"]`.
  - `#generateBtn[aria-disabled="true"]` quand `#errorsCard` est visible, `aria-disabled="false"` sinon.
  - `#fileNameView` (texte `VIRMAAAAMMJJRRR.TXT`), `#bdSame`, `#bdCpa`, `#bdOther` (texte `N · montant`), `#nbEmployes`, `#montantTotal`.
  - État vide : `#dropZone` visible et `#employeeTable` masqué quand `employees` est vide ; l'inverse après import.

- [ ] **Step 1 : ajouter le helper et l'utiliser**

```js
async function goTo(page, view) {
    await page.click(`#mainNav a[data-view="${view}"]`);
    await page.waitForSelector(`#view-${view}`, { state: "visible" });
}
```
Dans `fillSettings` : `await goTo(page, "identite")` au début, `await goTo(page, "remise")` à la fin. Avant chaque `page.fill("#compte", …)` isolé du groupe 3 : `goTo(page, "identite")`, puis `goTo(page, "remise")` avant `page.click("#previewBtn")`. Avant `page.click("#saveSettingsBtn")`, `page.setInputFiles("#logoFile", …)` et `page.click("#removeLogoBtn")` : `goTo(page, "identite")`. Après `page.reload()` l'application s'ouvre sur « remise » : `goTo(page, "identite")` avant les `inputValue`.

- [ ] **Step 2 : nouvelles assertions**

Groupe 1, après `importFile(page, valid)` :
```js
assert.strictEqual(await page.textContent("#fileNameView"), "VIRM20261221007.TXT", "nom de fichier affiché");
assert.strictEqual(await page.getAttribute("#generateBtn", "aria-disabled"), "false");
assert.deepStrictEqual(await page.$$eval("#employeeTable tbody tr", trs => trs.map(t => t.dataset.status)), ["ok", "ok", "ok"]);
assert.strictEqual(await page.isVisible("#dropZone"), false, "état plein : zone de dépôt masquée");
assert.strictEqual(await page.isVisible("#employeeTable"), true);
assert.match(await page.textContent("#bdSame"), /^1 · 10 000,00$/);
assert.match(await page.textContent("#bdCpa"), /^1 · 1 500,50$/);
assert.match(await page.textContent("#bdOther"), /^1 · 0,30$/);
```
(normaliser les espaces insécables : `.replace(/\u202f|\u00a0/g, " ")` avant le `match`).

Groupe 2, après `importFile(page, invalid)` :
```js
assert.strictEqual(await page.getAttribute("#generateBtn", "aria-disabled"), "true");
const statuses = await page.$$eval("#employeeTable tbody tr", trs => trs.map(t => t.dataset.status));
assert.deepStrictEqual(statuses, ["error", "error", "error", "error", "warning"]);
await page.fill("#searchInput", "CLE FAUSSE");
assert.deepStrictEqual(await page.$$eval("#employeeTable tbody tr", trs => trs.map(t => t.dataset.status)), ["warning"], "le statut suit le bénéficiaire filtré");
await page.fill("#searchInput", "");
await page.click('#employeeTable th[data-col="Nom"]');   // tri : CLE FAUSSE passe en tête
assert.strictEqual(await page.getAttribute("#employeeTable tbody tr:first-child", "data-status"), "warning", "statuts recalculés après tri");
```

Après `page.click("#clearBtn")` du groupe 2 :
```js
assert.strictEqual(await page.isVisible("#dropZone"), true, "état vide : zone de dépôt visible");
assert.strictEqual(await page.isVisible("#employeeTable"), false);
```

Groupe 3, après le `page.reload()` et avant `goTo(page, "identite")` :
```js
assert.strictEqual(await page.isVisible("#dropZone"), true, "rechargement : état vide");
assert.strictEqual(await page.textContent("#nbEmployes"), "0");
assert.strictEqual(await page.textContent("#fileNameView"), `VIRM${todayCompact}007.TXT`);  // todayCompact = AAAAMMJJ local calculé dans le test
```

Historique (nouveau bloc, après le téléchargement du groupe 1 qui a créé une entrée) :
```js
await goTo(page, "historique");
assert.ok((await page.$$("#historyTable tbody tr")).length >= 1, "une génération dans l'historique");
await page.click('#historyTable button[data-action="view"]');
await page.waitForSelector("#view-remise", { state: "visible" });
assert.ok((await page.inputValue("#previewText")).startsWith("VIRM004010"), "Voir ramène sur la remise et montre le TXT");
```

- [ ] **Step 3 : lancer, vérifier l'échec**

Run : `npm test`
Expected : ÉCHEC sur `#mainNav a[data-view="identite"]` introuvable (timeout).

- [ ] **Step 4 : commit**

```bash
git add tests/format.test.js && git commit -m "Tests : navigation par vues, statut par ligne, état vide"
```

### Task 2 : Polices embarquées

**Files:**
- Create: `vendor/fonts/IBMPlexSans-{Regular,Medium,SemiBold}.woff2`, `vendor/fonts/IBMPlexMono-{Regular,Medium}.woff2`, `vendor/fonts/LICENSE-IBM-Plex` (OFL 1.1)
- Modify: `service-worker.js` (`CACHE_NAME = "cpa-v5"`, les cinq fichiers ajoutés à la liste), `package.json` (`"vendor/fonts/**"` déjà couvert si `files` contient `vendor/**` ; sinon l'ajouter ; `"version": "2.3.0"`)

- [ ] **Step 1 : récupérer les woff2 latin** via l'API CSS de Google Fonts (`https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap`, User-Agent Chrome pour obtenir du woff2), télécharger les URL `fonts.gstatic.com` du sous-ensemble `latin`, renommer comme ci-dessus. Si le téléchargement échoue : créer quand même le dossier avec le LICENSE et noter le repli système dans le README ; les `@font-face` restent.
- [ ] **Step 2 : vérifier** `ls -la vendor/fonts` : 5 fichiers, 15–60 Ko chacun ; `file` répond `Web Open Font Format (Version 2)`.
- [ ] **Step 3 : commit** `git add vendor/fonts service-worker.js package.json && git commit -m "Polices IBM Plex embarquées, cache SW v5, version 2.3.0"`

### Task 3 : Nouvelle page et feuille de style

**Files:**
- Rewrite: `index.html`, `style.css`

**Interfaces:**
- Consumes : le contrat DOM de la tâche 1.
- Produces : la structure que la tâche 4 pilote :
  - `nav#mainNav` : logo `img.logo` (src `logo.png`), `#navSociete`, `#navCompte` (texte), liens `a[data-view]` ×3 avec classe `active` sur la vue courante, bouton `#downloadTemplateBtn`, pied « Format CPA Virement EDI · Annexe 01 ».
  - `section#view-remise` : en-tête (`h1` « Remise de virements », `code#fileNameView`, boutons `#previewBtn`, `#pdfBtn`, `#generateBtn.primary`, `#clearBtn`, `#themeToggle`) ; bandeau `.kpis` (`#nbEmployes`, `#montantTotal`, `#bdSame`, `#bdCpa`, `#bdOther`) ; ligne `.params` (`#reference`, `#dateVirement`, `#sourceFileView` readonly + `#browseBtn`, `#searchInput`) ; `#errorsCard` et `#warningsCard` (structure interne inchangée : `h2` avec `#errorsCount`, `ul#errorsList` ; idem warnings) ; `#dropZone` (état vide, contient `input#excelFile hidden`) ; `.table-box` avec `table#employeeTable` dont `thead` gagne une première colonne `th` vide (`data-col` absent, non triable) ; `#previewCard` repliable avec `#previewText` et `#closePreviewBtn` ; `p#lastGeneration`.
  - `section#view-historique` : `h1`, `#clearHistoryBtn`, `table#historyTable` (mêmes colonnes).
  - `section#view-identite` : `h1`, formulaire actuel en deux colonnes (tous les champs), bloc logo (`#logoFile`, `#logoPreview`, `#removeLogoBtn`), `#saveSettingsBtn`, `#resetSettingsBtn`, `#settingsStatus`, rappel « conservé sur ce poste uniquement ».
  - `img#companyLogo` masqué conservé pour jsPDF.
  - CSS : `.view{display:none}.view.active{display:block}` ; `tr[data-status="error"]{background:var(--err-bg)}`, `tr[data-status="warning"]{background:var(--warn-bg)}` ; première cellule `td.status` avec `.dot` colorée selon `data-status` ; `#generateBtn[aria-disabled="true"]{opacity:.55;cursor:not-allowed}` ; `body.dark` redéfinit les variables ; `@media (max-width:1100px)` : nav 64 px, libellés masqués, icônes seules ; `@media (max-width:760px)` : nav en barre horizontale.

- [ ] **Step 1 : écrire `index.html`** selon la maquette Option B (fichier `project/OptionB.dc.html` du canvas comme référence visuelle ; toutes les chaînes en français, aucun emoji, aucune valeur pré-remplie).
- [ ] **Step 2 : écrire `style.css`** : variables (`--ink --muted --bg --panel --line --nav --accent --err --warn --ok --err-bg --warn-bg`), `@font-face` ×5, mise en page `.app{display:flex;min-height:100vh}`, nav 220 px, contenu `flex:1;min-width:0`, composants ci-dessus, mode sombre, deux points de rupture.
- [ ] **Step 3 : vérifier** `npm test` : les erreurs restantes concernent le JS (vue qui ne change pas, `data-status` absent), plus aucune erreur « sélecteur introuvable ».
- [ ] **Step 4 : commit** `git add index.html style.css && git commit -m "Interface poste de travail : structure et styles"`

### Task 4 : Greffes JavaScript

**Files:**
- Modify: `app.js`

**Interfaces:**
- Produces :
  - `showView(name: "remise"|"historique"|"identite"): void` — pose `.active` sur la section et le lien, retire ailleurs.
  - `let rowStatus = []` — par indice de `employees` : `"ok"|"warning"|"error"`.
  - `markRows(errors: string[], warnings: string[]): void` — remplit `rowStatus` à partir de `/^Ligne (\d+) –/` (indice = N − 2), erreurs prioritaires sur avertissements, puis `fillTable()` si un filtre est actif sinon rendu courant.
  - `refreshValidation(): {errors, warnings}` — `validateAll()` + `showErrors` + `markRows` + `setGenerateState(errors.length > 0)`.
  - `setGenerateState(blocked: boolean): void` — `aria-disabled` sur `#generateBtn`.
  - `setEmptyState(): void` — `#dropZone` affiché et `.table-box` masqué si `employees.length === 0`, inverse sinon.
  - `updateDashboard()` étendu : `#fileNameView` = `fileNameFor(validateHeader().header)` ; `#bdSame/#bdCpa/#bdOther` = `${n} · ${montant.toLocaleString("fr-FR",{minimumFractionDigits:2})}` depuis `breakdown(employees, compte)` ; `#nbEmployes`, `#montantTotal` inchangés ; `#navSociete`, `#navCompte` depuis les champs ; `#lastGeneration` depuis `readHistory()[0]` (« Dernière génération : date à heure · fichier · N opérations · total DA », ou « Aucune génération sur ce poste »).

- [ ] **Step 1 : routeur** — écouteur délégué sur `#mainNav` (`a[data-view]`, `preventDefault`) ; `showView("remise")` au `DOMContentLoaded`. `#closePreviewBtn` masque `#previewCard`. `#browseBtn` déclenche `#excelFile.click()`.
- [ ] **Step 2 : `fillTable`** — ajoute `data-status` sur chaque `<tr>` (via `rowStatus[employees.indexOf(emp)] ?? "ok"`) et la cellule `<td class="status"><span class="dot"></span></td>` en tête ; `#sourceFileView` reçoit `${file.name} · ${rows.length} lignes` dans `loadExcelFile`.
- [ ] **Step 3 : brancher `refreshValidation`** dans `loadExcelFile` (à la place de `validateAll`+`showErrors`), `sortTable` (après le tri), `clearApp` (puis `rowStatus = []`, `setEmptyState()`), et après `fillSettings` équivalent : écouteurs `input` sur `#compte` et `#reference`/`#dateVirement` appellent `updateDashboard()` ; `previewTxt`/`downloadTxt` appellent `refreshValidation()` avant `buildCPA()` quand `employees.length > 0`.
- [ ] **Step 4 : `showHistory`** — `showView("remise")` avant d'afficher l'aperçu. `loadHistory` : boutons « Voir » / « Supprimer » sans emoji ; appeler `updateDashboard()` à la fin pour rafraîchir `#lastGeneration`.
- [ ] **Step 5 : `setEmptyState()`** appelé dans `loadExcelFile`, `clearApp`, `DOMContentLoaded`.
- [ ] **Step 6 : lancer** `npm test` — Expected : les six groupes `✔`, code de sortie 0.
- [ ] **Step 7 : commit** `git add app.js && git commit -m "Vues, statut par ligne, compteurs, état vide"`

### Task 5 : Vérification visuelle, documentation, livraison

**Files:**
- Create: `tests/out/shots/*.png` (non versionné), `README.md` (section « Interface »), `dist/CPA-v2.3.0-INTERFACE.zip`

- [ ] **Step 1 : captures Playwright** à 1280×800 et 1024×768 : état vide, remise avec `invalide.xlsx` importé, historique, identité, et remise en mode sombre. Script jetable dans le scratchpad, données de test uniquement.
- [ ] **Step 2 : lire chaque capture** ; corriger dans `style.css` ce qui déborde, se chevauche ou manque de contraste ; vérifier `document.documentElement.scrollWidth <= 1024` à 1024 px (Review Focus 5). Relancer `npm test` après toute correction.
- [ ] **Step 3 : README** — remplacer la description de l'interface (vues, état vide, statuts de ligne, polices embarquées) ; aucune capture avec données réelles.
- [ ] **Step 4 : zip** `dist/CPA-v2.3.0-INTERFACE.zip` depuis `git archive` de HEAD (préfixe `TXT-GEN-SLR-CPA/`), puis `unzip -l | grep -c` = nombre de fichiers suivis ; `grep -r` du zip extrait pour les motifs de données d'entreprise (aucun résultat attendu).
- [ ] **Step 5 : commit** `git add README.md style.css && git commit -m "Interface 2.3.0 : documentation et ajustements visuels"`
