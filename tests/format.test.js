// Tests de bout en bout : l'application est chargée dans Chromium (Playwright),
// des fichiers Excel sont importés, et le TXT produit est vérifié contre le format CPA.
//
// Lancement : npm test   (nécessite playwright + Chromium installés, et python3 pour servir les fichiers)

const path = require("path");
const fs = require("fs");
const assert = require("assert");
const { spawn } = require("child_process");
const { chromium } = require("playwright");
const XLSX = require("../vendor/xlsx.full.min.js");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(__dirname, "out");
const PORT = 8765;
fs.mkdirSync(OUT, { recursive: true });

const COLUMNS = ["N°", "RIB", "Nom", "Adresse", "Montant", "Motif"];
const OLD_COLUMNS = ["N°", "Mois", "Sens", "RIB", "Nom", "Adresse", "Montant", "Motif"]; // modèle 2.3 et antérieur
function withKey(rib18) {
    const key = 97n - ((BigInt(rib18.slice(3, 18)) * 100n) % 97n);
    return rib18 + String(key).padStart(2, "0");
}
const COMPTE = withKey("004000000123456789");       // compte société, agence 00000
const RIB_A = withKey("004000009876543210");        // même agence CPA
const RIB_B = withKey("004001239876543210");        // autre agence CPA
const RIB_C = withKey("005000009876543210");        // autre banque

function writeXlsx(name, rows, columns = COLUMNS) {
    const ws = XLSX.utils.aoa_to_sheet([columns, ...rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "MODELE CPA");
    const file = path.join(OUT, name);
    fs.writeFileSync(file, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
    return file;
}

async function waitForServer(url, tries = 50) {
    for (let i = 0; i < tries; i++) {
        try {
            const r = await fetch(url);
            if (r.ok) return;
        } catch (e) { /* pas encore prêt */ }
        await new Promise(r => setTimeout(r, 100));
    }
    throw new Error("Serveur HTTP de test injoignable");
}

async function goTo(page, view) {
    await page.click(`#mainNav a[data-view="${view}"]`);
    await page.waitForSelector(`#view-${view}`, { state: "visible" });
}

function todayCompact() {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

const nbsp = s => s.replace(/\u202f|\u00a0/g, " ");

async function fillSettings(page) {
    await goTo(page, "identite");
    await page.fill("#compte", COMPTE);
    await page.fill("#societe", "SOCIÉTÉ TEST SARL");          // accent : doit devenir SOCIETE
    await page.fill("#adresseSociete", "ZONE D'ACTIVITÉ N°5 SÉTIF"); // ° et accents : doivent disparaître
    await goTo(page, "remise");
    await page.fill("#reference", "7");
    await page.fill("#dateVirement", "2026-12-21");
    await page.fill("#moisSalaire", "2026-11");   // salaire de novembre remis en décembre : clé MMAA = 1126
}

async function importFile(page, file) {
    await page.setInputFiles("#excelFile", file);
    await page.waitForFunction(() => document.querySelectorAll("#employeeTable tbody tr").length > 0);
}

(async () => {
    const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: ROOT, stdio: "ignore" });
    const browser = await chromium.launch();
    let failures = 0;

    try {
        await waitForServer(`http://127.0.0.1:${PORT}/index.html`);
        const page = await browser.newPage({ acceptDownloads: true });
        const dialogs = [];
        page.on("dialog", async d => { dialogs.push(d.message()); await d.accept(); });
        await page.goto(`http://127.0.0.1:${PORT}/index.html`);

        // ---------- 1. Fichier valide, cas limites de typage Excel ----------
        const valid = writeXlsx("valide.xlsx", [
            ["000001", RIB_A, "Éric MÜLLER-Çağlar", "Cité des 1000 Logements, Sétif", "10000", "SALAIRE 11/26"],
            [2, RIB_B, "nom prenom", "adresse", "1 500,50", "salaire"],      // N° numérique ; montant texte FR
            ["3", RIB_C, "A".repeat(50), "B".repeat(70), 0.1 + 0.2, "C".repeat(70)] // longueurs max exactes ; flottant
        ]);

        await fillSettings(page);
        await importFile(page, valid);
        assert.strictEqual(await page.textContent("#fileNameView"), "VIRM20261221007.TXT", "nom de fichier affiché");
        assert.strictEqual(await page.getAttribute("#generateBtn", "aria-disabled"), "false", "génération possible");
        assert.deepStrictEqual(await page.$$eval("#employeeTable tbody tr", trs => trs.map(t => t.dataset.status)), ["ok", "ok", "ok"], "statuts des lignes");
        assert.strictEqual(await page.isVisible("#dropZone"), false, "état plein : zone de dépôt masquée");
        assert.strictEqual(await page.isVisible("#employeeTable"), true, "état plein : tableau visible");
        assert.strictEqual(nbsp(await page.textContent("#bdSame")), "1 · 10 000,00", "même agence");
        assert.strictEqual(nbsp(await page.textContent("#bdCpa")), "1 · 1 500,50", "autres agences CPA");
        assert.strictEqual(nbsp(await page.textContent("#bdOther")), "1 · 0,30", "autres banques");
        assert.strictEqual(await page.isVisible("#errorsCard"), false, "fichier valide : aucune erreur attendue");
        assert.strictEqual(await page.isVisible("#warningsCard"), false, "fichier valide : aucun avertissement attendu");

        // Le TXT vérifié est le fichier réellement téléchargé (celui que reçoit la banque).
        const [download] = await Promise.all([
            page.waitForEvent("download"),
            page.click("#generateBtn")
        ]);
        const saved = path.join(OUT, "VIRM.TXT");
        await download.saveAs(saved);
        assert.strictEqual(download.suggestedFilename(), "VIRM20261221007.TXT", "nom de fichier VIRM + date + référence");
        const txt = fs.readFileSync(saved, "latin1");
        assert.ok(txt.length > 0, "fichier vide");

        const lines = txt.split("\r\n");
        assert.strictEqual(lines.length, 5, "1 en-tête + 3 détails + 1 fin");
        assert.strictEqual(lines[0].length, 220, "en-tête : 220 caractères");
        [1, 2, 3].forEach(i => assert.strictEqual(lines[i].length, 320, `détail ${i} : 320 caractères`));
        assert.strictEqual(lines[4].length, 100, "fin : 100 caractères");
        assert.ok(/^[\x20-\x7E\r\n]*$/.test(txt), "le fichier doit être ASCII pur");
        assert.ok(!txt.includes("\n") || txt.split("\n").every((l, i, a) => i === a.length - 1 || l.endsWith("\r")), "fins de ligne CRLF");

        // En-tête
        const h = lines[0];
        assert.strictEqual(h.slice(0, 36), ("VIRM" + "004" + "010" + "0" + "1" + COMPTE).padEnd(36), "clé en-tête (Annexe 01)");
        assert.strictEqual(h.slice(36, 86).trim(), "SOCIETE TEST SARL", "société normalisée");
        assert.strictEqual(h.slice(86, 156).trim(), "ZONE D'ACTIVITE N 5 SETIF", "adresse normalisée");
        assert.strictEqual(h.slice(156, 164), "20261221", "date AAAAMMJJ");
        assert.strictEqual(h.slice(164, 167), "007", "référence sur 3");
        assert.strictEqual(h.slice(167, 173), "000003", "nombre de lignes");
        // 10000 + 1500.50 + 0.30 = 11500.80 DA = 1150080 centimes
        assert.strictEqual(h.slice(173, 189), "0000000001150080", "total en centimes");
        assert.strictEqual(h.slice(189).trim(), "", "reste de l'en-tête vide");

        // Détail 1 : accents retirés, majuscules
        const d1 = lines[1];
        assert.strictEqual(d1.slice(0, 35), ("000001" + "1126" + "1" + RIB_A).padEnd(35), "clé détail 1");
        assert.strictEqual(d1.slice(35, 85).trim(), "ERIC MULLER-CAGLAR", "nom normalisé");
        assert.strictEqual(d1.slice(85, 155).trim(), "CITE DES 1000 LOGEMENTS, SETIF", "adresse normalisée");
        assert.strictEqual(d1.slice(155, 170), "000000001000000", "montant détail 1");
        assert.strictEqual(d1.slice(170, 240).trim(), "SALAIRE 11/26", "libellé sur 70");
        assert.strictEqual(d1.slice(240), " ".repeat(80), "filler 80 après le libellé");

        // Détail 2 : valeurs numériques Excel -> zéros à gauche, PAS d'addition arithmétique
        const d2 = lines[2];
        assert.strictEqual(d2.slice(0, 35), ("000002" + "1126" + "1" + RIB_B).padEnd(35), "clé détail 2 (cellules numériques)");
        assert.strictEqual(d2.slice(155, 170), "000000000150050", "montant « 1 500,50 »");

        // Détail 3 : longueurs maximales exactes acceptées
        const d3 = lines[3];
        assert.strictEqual(d3.slice(35, 85), "A".repeat(50));
        assert.strictEqual(d3.slice(85, 155), "B".repeat(70));
        assert.strictEqual(d3.slice(155, 170), "000000000000030", "0.1 + 0.2 -> 30 centimes");
        assert.strictEqual(d3.slice(170, 240), "C".repeat(70), "libellé 70 caractères accepté");

        assert.strictEqual(lines[4], "FVIR".padEnd(100), "ligne de fin");

        // Aperçu : identique au fichier (un <textarea> normalise CRLF en LF à l'affichage).
        await page.click("#previewBtn");
        const preview = await page.inputValue("#previewText");
        assert.strictEqual(preview, txt.replace(/\r\n/g, "\n"), "aperçu = fichier téléchargé");
        // L'historique conserve le TXT brut (avec CRLF).
        const hist = await page.evaluate(() => JSON.parse(localStorage.getItem("cpaHistory"))[0]);
        assert.strictEqual(hist.txt, txt, "historique = fichier téléchargé");
        assert.strictEqual(hist.employees, 3);
        console.log("✔ fichier valide : format CPA respecté (220/320/100, ASCII, CRLF, totaux)");

        // Bordereau PDF : généré avec les bibliothèques embarquées
        const [pdf] = await Promise.all([
            page.waitForEvent("download"),
            page.click("#pdfBtn")
        ]);
        const pdfPath = path.join(OUT, "Bordereau.pdf");
        await pdf.saveAs(pdfPath);
        assert.strictEqual(pdf.suggestedFilename(), "Bordereau_VIRM20261221007.pdf");
        assert.ok(fs.readFileSync(pdfPath).slice(0, 5).toString() === "%PDF-", "fichier PDF valide");
        console.log("✔ bordereau PDF généré");

        // Historique : « Voir » ramène sur la remise et affiche le TXT, visible à l'écran même avec une longue remise chargée
        const long = writeXlsx("long.xlsx", Array.from({ length: 60 }, (_, i) => [
            String(i + 1).padStart(6, "0"), withKey("004000009" + String(i + 1).padStart(9, "0")), `BENEFICIAIRE ${i + 1}`, "ADRESSE", "1000", "SALAIRE"
        ]));
        await page.click("#clearBtn");
        await importFile(page, long);
        await goTo(page, "historique");
        assert.ok((await page.$$("#historyTable tbody tr")).length >= 1, "une génération dans l'historique");
        await page.click('#historyTable button[data-action="view"]');
        await page.waitForSelector("#view-remise", { state: "visible" });
        assert.ok((await page.inputValue("#previewText")).startsWith("VIRM004010"), "Voir ramène sur la remise et montre le TXT");
        await page.waitForTimeout(300);
        assert.ok(await page.evaluate(() => {
            const r = document.getElementById("previewCard").getBoundingClientRect();
            return r.top >= 0 && r.top < window.innerHeight;
        }), "l'aperçu est amené à l'écran");
        console.log("✔ historique : consultation d'une génération");

        // ---------- 2. Fichier invalide : chaque erreur doit être détectée et bloquer ----------
        const invalid = writeXlsx("invalide.xlsx", [
            ["000001", Number("799999123456789012"), "N".repeat(51), "X".repeat(71), "abc", "M".repeat(71)],
            ["4", "0040000001234567891", "", "", -5, ""],
            ["5", RIB_A, "DOUBLON 1", "ok", 100, "ok"],
            ["5", RIB_A, "DOUBLON 2", "ok", 100, "ok"],
            ["7", "00400123012345678900", "CLE FAUSSE", "ok", 150000, "ok"],
            ["8", "DZ59 0040 0123 0123 4567 8900", "IBAN", "ok", 100, "ok"]
        ]);
        await page.click("#clearBtn");
        await importFile(page, invalid);
        assert.strictEqual(await page.isVisible("#errorsCard"), true, "fichier invalide : panneau d'erreurs visible");
        assert.strictEqual(await page.getAttribute("#generateBtn", "aria-disabled"), "true", "génération signalée bloquée");
        assert.deepStrictEqual(await page.$$eval("#employeeTable tbody tr", trs => trs.map(t => t.dataset.status)),
            ["error", "error", "ok", "error", "warning", "error"], "statut par ligne"); // ligne 4 : première occurrence du doublon, seule la seconde est marquée
        const errors = await page.$$eval("#errorsList li", els => els.map(e => e.textContent));
        const expect = (re, label) => assert.ok(errors.some(e => re.test(e)), `erreur attendue non détectée : ${label}\n${errors.join("\n")}`);
        expect(/Ligne 2 – RIB : la cellule Excel est au format Nombre/, "RIB numérique");
        expect(/Ligne 2 – Nom : 50 caractères maximum \(51\)/, "nom 51");
        expect(/Ligne 2 – Adresse : 70 caractères maximum \(71\)/, "adresse 71");
        expect(/Ligne 2 – Montant : valeur non numérique/, "montant abc");
        expect(/Ligne 2 – Motif : 70 caractères maximum \(71\)/, "motif 71");
        expect(/Ligne 3 – RIB : 20 chiffres attendus \(19 trouvés/, "RIB 19 chiffres");
        expect(/Ligne 3 – Nom : champ obligatoire/, "nom vide");
        expect(/Ligne 3 – Adresse : champ obligatoire/, "adresse vide");
        expect(/Ligne 3 – Montant : doit être strictement positif/, "montant négatif");
        expect(/Ligne 3 – Motif : libellé obligatoire/, "motif vide");
        expect(/Ligne 7 – RIB : IBAN détecté/, "IBAN refusé avec un message explicite");
        assert.ok(!errors.some(e => /Mois|Sens/.test(e)), "plus aucune erreur Mois/Sens : colonnes supprimées\n" + errors.join("\n"));
        expect(/Ligne 5 – RIB : doublon avec la ligne 4/, "RIB en doublon");
        expect(/Ligne 5 – N° : doublon avec la ligne 4/, "N° en doublon");
        const warns = await page.$$eval("#warningsList li", els => els.map(e => e.textContent));
        assert.ok(warns.some(w => /Ligne 6 – RIB : la clé « 00 » ne correspond pas/.test(w)), "avertissement clé RIB\n" + warns.join("\n"));
        assert.ok(warns.some(w => /Ligne 6 – Montant : 150.000 DA vers une autre agence/.test(w.replace(/\u202f|\u00a0/g, "."))), "avertissement plafond autre agence\n" + warns.join("\n"));
        await page.fill("#searchInput", "CLE FAUSSE");
        assert.deepStrictEqual(await page.$$eval("#employeeTable tbody tr", trs => trs.map(t => t.dataset.status)), ["warning"], "le statut suit le bénéficiaire filtré");
        await page.fill("#searchInput", "");
        await page.click('#employeeTable th[data-col="Montant"]');
        await page.click('#employeeTable th[data-col="Montant"]');   // tri décroissant : 150 000 DA (CLE FAUSSE) passe en tête
        assert.strictEqual(await page.getAttribute("#employeeTable tbody tr:first-child", "data-status"), "warning", "statuts recalculés après tri");

        dialogs.length = 0;
        await page.click("#previewBtn");
        assert.ok(dialogs.some(m => /erreur\(s\) bloquante\(s\)/.test(m)), "la prévisualisation doit être bloquée");
        dialogs.length = 0;
        let downloaded = false;
        page.once("download", () => { downloaded = true; });
        await page.click("#generateBtn", { force: true });   // bouton marqué aria-disabled : le clic reste possible et doit expliquer le blocage
        await page.waitForTimeout(300);
        assert.strictEqual(downloaded, false, "aucun TXT ne doit être téléchargé avec des erreurs");
        assert.ok(dialogs.some(m => /erreur\(s\) bloquante\(s\)/.test(m)), "le téléchargement doit être bloqué");
        console.log(`✔ fichier invalide : ${errors.length} erreurs détectées, génération bloquée`);

        // ---------- 3. Paramètres : compte invalide bloque, et les paramètres persistent ----------
        await page.click("#clearBtn");
        assert.strictEqual(await page.isVisible("#dropZone"), true, "état vide : zone de dépôt visible");
        assert.strictEqual(await page.isVisible("#employeeTable"), false, "état vide : tableau masqué");
        await importFile(page, valid);
        await goTo(page, "identite");
        await page.fill("#compte", "123");
        await goTo(page, "remise");
        assert.strictEqual(await page.getAttribute("#generateBtn", "aria-disabled"), "true", "validation rafraîchie dès la modification du compte");
        assert.ok((await page.$$eval("#errorsList li", els => els.map(e => e.textContent))).some(e => /Compte CPA : 20 chiffres attendus/.test(e)), "erreur de compte affichée sans clic sur Aperçu");
        dialogs.length = 0;
        await page.click("#previewBtn");
        const errs2 = await page.$$eval("#errorsList li", els => els.map(e => e.textContent));
        assert.ok(errs2.some(e => /Compte CPA : 20 chiffres attendus \(3 saisis\)/.test(e)), "compte invalide détecté");
        await goTo(page, "identite");
        await page.fill("#compte", "00500000012345678900");
        await goTo(page, "remise");
        await page.click("#previewBtn");
        const errs3 = await page.$$eval("#errorsList li", els => els.map(e => e.textContent));
        assert.ok(errs3.some(e => /Compte CPA : le code banque doit être 004/.test(e)), "compte hors CPA refusé");

        await goTo(page, "identite");
        await page.fill("#compte", COMPTE);
        await page.click("#saveSettingsBtn");
        await page.reload();
        assert.strictEqual(await page.isVisible("#dropZone"), true, "rechargement : état vide");
        assert.strictEqual(await page.textContent("#nbEmployes"), "0", "rechargement : compteur à zéro");
        assert.strictEqual(await page.textContent("#fileNameView"), `VIRM${todayCompact()}007.TXT`, "rechargement : nom de fichier recalculé");
        await goTo(page, "identite");
        assert.strictEqual(await page.inputValue("#societe"), "SOCIÉTÉ TEST SARL", "paramètres persistés après rechargement");
        assert.strictEqual(await page.inputValue("#compte"), COMPTE);
        // Logo de l'entreprise : enregistré localement, appliqué à l'en-tête et au PDF, persistant
        await page.setInputFiles("#logoFile", path.join(ROOT, "logo-192.png"));
        await page.waitForFunction(() => document.getElementById("companyLogo").src.startsWith("data:image/png"));
        await page.reload();
        assert.ok((await page.getAttribute("#logoPreview", "src")).startsWith("data:image/png"), "logo persistant après rechargement");
        assert.ok((await page.getAttribute("#mainNav .logo", "src")).startsWith("data:image/png"), "logo appliqué à la navigation");
        await goTo(page, "remise");
        await importFile(page, valid);
        const [pdf2] = await Promise.all([page.waitForEvent("download"), page.click("#pdfBtn")]);
        await pdf2.saveAs(path.join(OUT, "Bordereau_logo.pdf"));
        await goTo(page, "identite");
        await page.click("#removeLogoBtn");
        await page.waitForFunction(() => document.getElementById("logoPreview").getAttribute("src") === "logo.png");
        console.log("✔ paramètres : validation du compte, persistance locale, logo personnalisé");

        // ---------- 4. Colonnes manquantes ----------
        const ws = XLSX.utils.aoa_to_sheet([["Nom", "Montant"], ["X", 1]]);
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "S");
        const badCols = path.join(OUT, "colonnes.xlsx");
        fs.writeFileSync(badCols, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
        dialogs.length = 0;
        await page.setInputFiles("#excelFile", badCols);
        await page.waitForTimeout(500);
        assert.ok(dialogs.some(m => /Colonnes manquantes.*: N°, RIB, Adresse, Motif$/m.test(m)), "colonnes manquantes signalées");
        console.log("✔ colonnes manquantes signalées");

        // ---------- 4b. Ancien modèle à 8 colonnes : accepté, Mois/Sens ignorés ; mois de salaire obligatoire ----------
        const old = writeXlsx("ancien.xlsx", [["1", "0926", "1", RIB_A, "ANCIEN MODELE", "ok", 100, "ok"]], OLD_COLUMNS);
        await goTo(page, "remise");
        await page.click("#clearBtn");
        await importFile(page, old);
        assert.strictEqual(await page.getAttribute("#generateBtn", "aria-disabled"), "false", "ancien modèle accepté");
        assert.strictEqual((await page.$$eval("#employeeTable thead th", ths => ths.map(t => t.dataset.col).filter(Boolean))).join(","), "N°,RIB,Nom,Adresse,Montant,Motif", "tableau sans Mois ni Sens");
        await page.click("#previewBtn");
        assert.strictEqual((await page.inputValue("#previewText")).split(/\r?\n/)[1].slice(0, 11), "000001" + "1126" + "1", "clé MMAA prise du mois de salaire, pas de la colonne Mois");
        await page.fill("#moisSalaire", "");
        assert.strictEqual(await page.getAttribute("#generateBtn", "aria-disabled"), "true", "mois de salaire vide : génération bloquée");
        assert.ok((await page.$$eval("#errorsList li", els => els.map(e => e.textContent))).some(e => /Mois de salaire : obligatoire/.test(e)), "erreur mois de salaire");
        await page.fill("#moisSalaire", "2026-11");
        const [tpl] = await Promise.all([page.waitForEvent("download"), page.click("#downloadTemplateBtn")]);
        const tplPath = path.join(OUT, "MODELE_CPA.xlsx");
        await tpl.saveAs(tplPath);
        const tplRows = XLSX.utils.sheet_to_json(XLSX.read(fs.readFileSync(tplPath)).Sheets["MODELE CPA"], { header: 1 });
        assert.deepStrictEqual(tplRows[0], COLUMNS, "modèle Excel à six colonnes");
        assert.strictEqual(String(tplRows[1][0]), "1", "exemple du modèle : N° saisi « 1 »");
        console.log("✔ ancien modèle accepté, mois de salaire, modèle à six colonnes");

        // ---------- 5. Aucune donnée société dans le code source ----------
        const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
        assert.ok(!/value="\d{15,}"/.test(html), "aucun identifiant pré-rempli dans index.html");
        assert.ok(!/@gmail\.com|@yahoo\.|value="[^"]*(EURL|SARL|SPA)[^"]*"/i.test(html), "aucune donnée société dans index.html");
        console.log("✔ index.html vierge de données société");
    } catch (e) {
        failures++;
        console.error("✘ ÉCHEC :", e.message);
    } finally {
        await browser.close();
        server.kill();
    }
    process.exit(failures ? 1 : 0);
})();
