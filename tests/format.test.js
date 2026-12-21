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

const COLUMNS = ["N°", "Mois", "Sens", "RIB", "Nom", "Adresse", "Montant", "Motif"];
const RIB_A = "00400000012345678915";
const RIB_B = "00400000012345678916";
const RIB_C = "00400000012345678917";

function writeXlsx(name, rows) {
    const ws = XLSX.utils.aoa_to_sheet([COLUMNS, ...rows]);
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

async function fillSettings(page) {
    await page.fill("#compte", "00400000012345678915");
    await page.fill("#societe", "SOCIÉTÉ TEST SARL");          // accent : doit devenir SOCIETE
    await page.fill("#adresseSociete", "ZONE D'ACTIVITÉ N°5 SÉTIF"); // ° et accents : doivent disparaître
    await page.fill("#reference", "7");
    await page.fill("#dateVirement", "2026-12-21");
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
            ["000001", "1126", "1", RIB_A, "Éric MÜLLER-Çağlar", "Cité des 1000 Logements, Sétif", "10000", "SALAIRE 11/26"],
            [2, 126, 1, RIB_B, "nom prenom", "", "1 500,50", "salaire"],      // N°, Mois, Sens numériques ; montant texte FR
            ["000003", "1226", "1", RIB_C, "A".repeat(50), "B".repeat(70), 0.1 + 0.2, "C".repeat(15)] // longueurs max exactes ; flottant
        ]);

        await fillSettings(page);
        await importFile(page, valid);
        assert.strictEqual(await page.isVisible("#errorsCard"), false, "fichier valide : aucune erreur attendue");

        // Le TXT vérifié est le fichier réellement téléchargé (celui que reçoit la banque).
        const [download] = await Promise.all([
            page.waitForEvent("download"),
            page.click("#generateBtn")
        ]);
        const saved = path.join(OUT, "CPA_BANQUE.TXT");
        await download.saveAs(saved);
        assert.strictEqual(download.suggestedFilename(), "CPA_BANQUE.TXT");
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
        assert.strictEqual(h.slice(0, 36), ("VIRM00401001" + "00400000012345678915").padEnd(36), "clé en-tête");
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
        assert.strictEqual(d1.slice(170, 185).trim(), "SALAIRE 11/26", "motif");

        // Détail 2 : valeurs numériques Excel -> zéros à gauche, PAS d'addition arithmétique
        const d2 = lines[2];
        assert.strictEqual(d2.slice(0, 35), ("000002" + "0126" + "1" + RIB_B).padEnd(35), "clé détail 2 (cellules numériques)");
        assert.strictEqual(d2.slice(155, 170), "000000000150050", "montant « 1 500,50 »");

        // Détail 3 : longueurs maximales exactes acceptées
        const d3 = lines[3];
        assert.strictEqual(d3.slice(35, 85), "A".repeat(50));
        assert.strictEqual(d3.slice(85, 155), "B".repeat(70));
        assert.strictEqual(d3.slice(155, 170), "000000000000030", "0.1 + 0.2 -> 30 centimes");
        assert.strictEqual(d3.slice(170, 185), "C".repeat(15));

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
        const pdfPath = path.join(OUT, "Bordereau_CPA.pdf");
        await pdf.saveAs(pdfPath);
        assert.strictEqual(pdf.suggestedFilename(), "Bordereau_CPA.pdf");
        assert.ok(fs.readFileSync(pdfPath).slice(0, 5).toString() === "%PDF-", "fichier PDF valide");
        console.log("✔ bordereau PDF généré");

        // ---------- 2. Fichier invalide : chaque erreur doit être détectée et bloquer ----------
        const invalid = writeXlsx("invalide.xlsx", [
            ["000001", "1326", "1", Number("799999123456789012"), "N".repeat(51), "X".repeat(71), "abc", "M".repeat(16)],
            ["4", "1126", "12", "0040000001234567891", "", "ok", -5, "ok"],
            ["5", "1126", "1", RIB_A, "DOUBLON 1", "ok", 100, "ok"],
            ["6", "1126", "1", RIB_A, "DOUBLON 2", "ok", 100, "ok"]
        ]);
        await page.click("#clearBtn");
        await importFile(page, invalid);
        assert.strictEqual(await page.isVisible("#errorsCard"), true, "fichier invalide : panneau d'erreurs visible");
        const errors = await page.$$eval("#errorsList li", els => els.map(e => e.textContent));
        const expect = (re, label) => assert.ok(errors.some(e => re.test(e)), `erreur attendue non détectée : ${label}\n${errors.join("\n")}`);
        expect(/Ligne 2 – Mois : format MMAA/, "mois 13");
        expect(/Ligne 2 – RIB : la cellule Excel est au format Nombre/, "RIB numérique");
        expect(/Ligne 2 – Nom : 50 caractères maximum \(51\)/, "nom 51");
        expect(/Ligne 2 – Adresse : 70 caractères maximum \(71\)/, "adresse 71");
        expect(/Ligne 2 – Montant : valeur non numérique/, "montant abc");
        expect(/Ligne 2 – Motif : 15 caractères maximum \(16\)/, "motif 16");
        expect(/Ligne 3 – Sens : 1 chiffres maximum/, "sens 2 chiffres");
        expect(/Ligne 3 – RIB : 20 chiffres attendus \(19 trouvés/, "RIB 19 chiffres");
        expect(/Ligne 3 – Nom : champ obligatoire/, "nom vide");
        expect(/Ligne 3 – Montant : doit être strictement positif/, "montant négatif");
        expect(/Ligne 5 – RIB : doublon avec la ligne 4/, "RIB en doublon");

        dialogs.length = 0;
        await page.click("#previewBtn");
        assert.ok(dialogs.some(m => /erreur\(s\) bloquante\(s\)/.test(m)), "la prévisualisation doit être bloquée");
        dialogs.length = 0;
        let downloaded = false;
        page.once("download", () => { downloaded = true; });
        await page.click("#generateBtn");
        await page.waitForTimeout(300);
        assert.strictEqual(downloaded, false, "aucun TXT ne doit être téléchargé avec des erreurs");
        assert.ok(dialogs.some(m => /erreur\(s\) bloquante\(s\)/.test(m)), "le téléchargement doit être bloqué");
        console.log(`✔ fichier invalide : ${errors.length} erreurs détectées, génération bloquée`);

        // ---------- 3. Paramètres : compte invalide bloque, et les paramètres persistent ----------
        await page.click("#clearBtn");
        await importFile(page, valid);
        await page.fill("#compte", "123");
        dialogs.length = 0;
        await page.click("#previewBtn");
        const errs2 = await page.$$eval("#errorsList li", els => els.map(e => e.textContent));
        assert.ok(errs2.some(e => /Compte CPA : 20 chiffres attendus \(3 saisis\)/.test(e)), "compte invalide détecté");

        await page.fill("#compte", "00400000012345678915");
        await page.click("#saveSettingsBtn");
        await page.reload();
        assert.strictEqual(await page.inputValue("#societe"), "SOCIÉTÉ TEST SARL", "paramètres persistés après rechargement");
        assert.strictEqual(await page.inputValue("#compte"), "00400000012345678915");
        console.log("✔ paramètres : validation du compte et persistance locale");

        // ---------- 4. Colonnes manquantes ----------
        const ws = XLSX.utils.aoa_to_sheet([["Nom", "Montant"], ["X", 1]]);
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "S");
        const badCols = path.join(OUT, "colonnes.xlsx");
        fs.writeFileSync(badCols, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
        dialogs.length = 0;
        await page.setInputFiles("#excelFile", badCols);
        await page.waitForTimeout(500);
        assert.ok(dialogs.some(m => /Colonnes manquantes.*N°, Mois, Sens, RIB, Adresse, Motif/.test(m)), "colonnes manquantes signalées");
        console.log("✔ colonnes manquantes signalées");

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
