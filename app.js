let employees = [];
let currentTxt = "";
let currentFileName = "VIRM.TXT";
let sortDirection = {};
let rowStatus = [];          // par indice de `employees` : "ok" | "warning" | "error"
let currentSourceName = "";  // nom du fichier Excel chargé (affichage uniquement)

// ==========================================
// FORMAT CPA : LARGEURS FIXES
// Source : CPA, « Guide de l'abonné – Service de transfert de fichiers de
// Virements EDI », Annexe 01 « Format du fichier d'Ordre de Virement EDI »
// (DGA.MSI / D.E.R.I, mise à jour 23/04/2012). Ne pas modifier sans la relire.
// ==========================================
const CPA = {
    BANK_CODE: "004",                 // Identifiant de la banque du donneur d'ordre (CPA)
    // Entête : VIRM(4) + code banque(3) + nature/type 010(3) + nature des fonds 0=DA(1) + indicateur RIB 1(1)
    HEADER_PREFIX: "VIRM" + "004" + "010" + "0" + "1",
    RIB_INDICATOR: "1",               // 1 = RIB (2 = IBAN, non pris en charge : préfixe IBAN toujours à blanc)
    OTHER_AGENCY_CEILING: 100000,     // DA : au-delà, remise « autre agence » signalée PLAF côté banque (guide agence)
    HEADER_LINE: 220,
    DETAIL_LINE: 320,
    FOOTER_LINE: 100,
    FOOTER: "FVIR",
    EOL: "\r\n",
    W: {
        headerKey: 36,     // préfixe (12) + RIB donneur d'ordre (20) + préfixe IBAN à blanc (4)
        societe: 50,
        adresseSociete: 70,
        date: 8,           // AAAAMMJJ
        reference: 3,
        nbLignes: 6,
        total: 16,         // centimes, zéros à gauche (filler 31 ensuite)
        detailKey: 35,     // N° d'ordre 10 = séquentiel(6) + MMAA(4) ; indicateur RIB(1) ; RIB(20) ; préfixe IBAN à blanc(4)
        numero: 6,
        mois: 4,           // MMAA
        sens: 1,           // indicateur de présence RIB/IBAN
        rib: 20,
        nom: 50,
        adresse: 70,
        montant: 15,       // centimes, zéros à gauche
        motif: 70,         // « Libellé » 70AN (filler 80 ensuite)
        compte: 20
    }
};

// Modèle 2.4 : six colonnes. Les colonnes Mois et Sens des anciens fichiers sont ignorées
// (le mois de salaire se saisit dans l'application, l'indicateur RIB vaut toujours 1).
const EXCEL_COLUMNS = ["N°", "RIB", "Nom", "Adresse", "Montant", "Motif"];

// ==========================================
// PARAMÈTRES SOCIÉTÉ (localStorage, jamais dans le code source)
// ==========================================
const SETTINGS_KEY = "cpaSettings";
const SETTINGS_FIELDS = [
    "compte", "societe", "reference", "dateVirement", "moisSalaire", "adresseSociete",
    "emailSociete", "rcSociete", "nifSociete", "artSociete", "nisSociete"
];

const DEFAULT_LOGO = "logo.png";
const LOGO_MAX_WIDTH = 800;
const LOGO_MAX_HEIGHT = 400;

function readSettings() {
    try {
        return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    } catch (e) {
        return {};
    }
}

function loadSettings() {
    const saved = readSettings();
    SETTINGS_FIELDS.forEach(id => {
        const el = document.getElementById(id);
        if (el && saved[id] !== undefined && saved[id] !== "") {
            el.value = saved[id];
        }
    });
    applyLogo(saved.logo);
}

function saveSettings() {
    const data = { logo: readSettings().logo };
    SETTINGS_FIELDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) data[id] = el.value;
    });
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(data));
    const status = document.getElementById("settingsStatus");
    if (status) {
        status.textContent = "Paramètres enregistrés sur cet appareil.";
        setTimeout(() => { status.textContent = ""; }, 2500);
    }
}

// Logo : fait partie de l'identité de l'entreprise, stocké localement comme les autres paramètres.
function applyLogo(dataUrl) {
    const src = dataUrl || DEFAULT_LOGO;
    ["companyLogo", "logoPreview"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.src = src;
    });
    const navLogo = document.querySelector("#mainNav .logo");
    if (navLogo) navLogo.src = src;
}

function setLogo(dataUrl) {
    const saved = readSettings();
    if (dataUrl) saved.logo = dataUrl; else delete saved.logo;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(saved));
    applyLogo(saved.logo);
}

function loadLogoFile(file) {
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) {
        alert("Le logo doit être une image PNG ou JPG.");
        return;
    }
    const reader = new FileReader();
    reader.onload = e => {
        const img = new Image();
        img.onload = () => {
            // Réduction pour tenir dans le stockage local et garder un PDF léger.
            const ratio = Math.min(1, LOGO_MAX_WIDTH / img.width, LOGO_MAX_HEIGHT / img.height);
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(img.width * ratio);
            canvas.height = Math.round(img.height * ratio);
            canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
            try {
                setLogo(canvas.toDataURL("image/png"));
            } catch (err) {
                alert("Impossible d'enregistrer le logo : " + err.message);
            }
        };
        img.onerror = () => alert("Image illisible.");
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
}

function resetSettings() {
    if (!confirm("Effacer les paramètres société enregistrés sur cet appareil ?")) return;
    localStorage.removeItem(SETTINGS_KEY);
    applyLogo(null);
    SETTINGS_FIELDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
    });
    document.getElementById("reference").value = "1";
    document.getElementById("dateVirement").value = todayLocalISO();
    document.getElementById("moisSalaire").value = todayLocalISO().slice(0, 7);
    onHeaderInput();
}

// ==========================================
// GESTION DU DROP ET DE L'IMPORT EXCEL
// ==========================================
const dropZone = document.getElementById("dropZone");

dropZone.addEventListener("click", () => {
    document.getElementById("excelFile").click();
});

dropZone.addEventListener("dragover", e => {
    e.preventDefault();
    dropZone.classList.add("dragover");
});

dropZone.addEventListener("dragleave", () => {
    dropZone.classList.remove("dragover");
});

dropZone.addEventListener("drop", e => {
    e.preventDefault();
    dropZone.classList.remove("dragover");
    const file = e.dataTransfer.files[0];
    if (file) {
        loadExcelFile(file);
    }
});

document.getElementById("excelFile").addEventListener("change", e => {
    const file = e.target.files[0];
    if (file) loadExcelFile(file);
    e.target.value = "";
});
document.getElementById("generateBtn").addEventListener("click", downloadTxt);
document.getElementById("previewBtn").addEventListener("click", previewTxt);
document.getElementById("clearBtn").addEventListener("click", clearApp);
document.getElementById("themeToggle").addEventListener("click", toggleTheme);
document.getElementById("searchInput").addEventListener("input", filterTable);
document.getElementById("downloadTemplateBtn").addEventListener("click", downloadTemplate);
document.getElementById("clearHistoryBtn").addEventListener("click", clearHistory);
document.getElementById("saveSettingsBtn").addEventListener("click", saveSettings);
document.getElementById("resetSettingsBtn").addEventListener("click", resetSettings);
document.getElementById("logoFile").addEventListener("change", e => {
    loadLogoFile(e.target.files[0]);
    e.target.value = "";
});
document.getElementById("removeLogoBtn").addEventListener("click", () => {
    if (confirm("Retirer le logo de l'entreprise ?")) setLogo(null);
});
// Toute modification de l'identité ou des paramètres de remise rafraîchit compteurs ET validation
// (compte -> agence -> avertissements « plafond » ; référence/date -> nom du fichier).
function onHeaderInput() {
    updateDashboard();
    if (employees.length > 0) refreshValidation();
}
["reference", "dateVirement", "moisSalaire", "compte", "societe", "adresseSociete"].forEach(id => {
    document.getElementById(id).addEventListener("input", onHeaderInput);
});
document.getElementById("browseBtn").addEventListener("click", () => document.getElementById("excelFile").click());
document.getElementById("closePreviewBtn").addEventListener("click", () => {
    document.getElementById("previewCard").style.display = "none";
});
dropZone.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        document.getElementById("excelFile").click();
    }
});

// ==========================================
// VUES (navigation latérale)
// ==========================================
function showView(name) {
    document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === `view-${name}`));
    document.querySelectorAll("#mainNav a[data-view]").forEach(a => a.classList.toggle("active", a.dataset.view === name));
    document.querySelector(".content").scrollTop = 0;
}

document.getElementById("mainNav").addEventListener("click", e => {
    const link = e.target.closest("a[data-view]");
    if (!link) return;
    e.preventDefault();
    showView(link.dataset.view);
});

window.addEventListener("DOMContentLoaded", () => {
    document.getElementById("dateVirement").value = todayLocalISO();
    loadSettings();
    // La date de virement n'est pas conservée d'une session à l'autre ; le mois de salaire l'est
    // (il change une fois par mois), avec le mois courant comme valeur de départ.
    document.getElementById("dateVirement").value = todayLocalISO();
    if (!document.getElementById("moisSalaire").value) {
        document.getElementById("moisSalaire").value = todayLocalISO().slice(0, 7);
    }
    showView("remise");
    setEmptyState();
    setGenerateState(false);
    loadHistory();
    updateDashboard();

    document.getElementById("pdfBtn").addEventListener("click", exportBorderauPDF);
});

// ==========================================
// OUTILS
// ==========================================
function todayLocalISO() {
    const d = new Date();
    const p = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// Le fichier CPA est en largeur fixe : un caractère = un octet.
// On retire donc les accents et tout caractère hors ASCII imprimable.
function normalizeText(value) {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^\x20-\x7E]/g, " ")
        .replace(/\s+/g, " ")
        .toUpperCase()
        .trim();
}

function digitsOf(value) {
    return String(value ?? "").replace(/[\s\u00a0]/g, "");
}

// Accepte 1500, "1500", "1500.50", "1500,50", "1 500,50". Retourne null si invalide.
function parseAmount(value) {
    if (typeof value === "number") {
        return Number.isFinite(value) ? value : null;
    }
    const cleaned = String(value ?? "").replace(/[\s\u00a0]/g, "").replace(",", ".");
    if (cleaned === "" || !/^\d+(\.\d+)?$/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
}

function sumAmounts(list) {
    let totalCents = 0;
    list.forEach(emp => {
        const amount = parseAmount(emp["Montant"]);
        if (amount !== null) totalCents += Math.round(amount * 100);
    });
    return totalCents / 100;
}

// Clé RIB algérienne : 97 - ((code agence + numéro de compte) x 100 mod 97).
// Vérifiée sur un RIB réel ; utilisée en avertissement, jamais en blocage.
function ribKeyIsValid(rib) {
    if (!/^\d{20}$/.test(rib)) return true;
    const body = BigInt(rib.slice(3, 18)) * 100n;
    const expected = 97n - (body % 97n);
    return Number(expected) === Number(rib.slice(18));
}

function padRight(value, length) {
    return String(value ?? "").padEnd(length, " ");
}

function formatAmount(value, length) {
    const amount = Math.round(Number(value) * 100);

    if (!Number.isSafeInteger(amount) || amount < 0) {
        throw new Error("Montant invalide : " + value);
    }

    const amountText = String(amount);
    if (amountText.length > length) {
        throw new Error(`Le montant ${value} dépasse la limite de ${length} caractères.`);
    }

    return amountText.padStart(length, "0");
}

// ==========================================
// VALIDATION
// Aucune troncature silencieuse : toute valeur hors format est une erreur.
// ==========================================
function validateHeader() {
    const errors = [];
    const W = CPA.W;

    const warnings = [];
    const compte = digitsOf(document.getElementById("compte").value);
    if (!new RegExp(`^\\d{${W.compte}}$`).test(compte)) {
        errors.push(`Compte CPA : ${W.compte} chiffres attendus (${compte.length} saisis).`);
    } else {
        if (!compte.startsWith(CPA.BANK_CODE)) {
            errors.push(`Compte CPA : le code banque doit être ${CPA.BANK_CODE} (CPA), trouvé « ${compte.slice(0, 3)} ».`);
        }
        if (!ribKeyIsValid(compte)) {
            warnings.push(`Compte CPA : la clé « ${compte.slice(18)} » ne correspond pas au calcul (clé RIB). Vérifiez la saisie.`);
        }
    }

    const societe = normalizeText(document.getElementById("societe").value);
    if (societe === "") errors.push("Société : champ obligatoire.");
    if (societe.length > W.societe) errors.push(`Société : ${W.societe} caractères maximum (${societe.length}).`);

    const adresse = normalizeText(document.getElementById("adresseSociete").value);
    if (adresse === "") errors.push("Adresse société : champ obligatoire (Annexe 01).");
    if (adresse.length > W.adresseSociete) errors.push(`Adresse société : ${W.adresseSociete} caractères maximum (${adresse.length}).`);

    const rawDate = document.getElementById("dateVirement").value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) errors.push("Date de virement : obligatoire.");

    const ref = Number(document.getElementById("reference").value);
    if (!Number.isInteger(ref) || ref < 1 || ref > 999) errors.push("Référence : entier entre 1 et 999.");

    // Mois de salaire AAAA-MM -> MMAA dans le numéro d'ordre de chaque ligne de détail.
    const rawMois = document.getElementById("moisSalaire").value;
    let mois = "";
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(rawMois)) {
        mois = rawMois.slice(5, 7) + rawMois.slice(2, 4);
    } else {
        errors.push("Mois de salaire : obligatoire (mois et année).");
    }

    return {
        errors,
        warnings,
        header: {
            compte,
            societe,
            adresse,
            date: rawDate.replaceAll("-", ""),
            reference: String(ref).padStart(W.reference, "0"),
            mois
        }
    };
}

function validateRow(emp, lineNumber, mois = "") {
    const errors = [];
    const W = CPA.W;
    const err = (champ, message) => errors.push(`Ligne ${lineNumber} – ${champ} : ${message}`);

    const digitField = (champ, value, width, label) => {
        const s = digitsOf(value);
        if (s === "") { err(label, "champ obligatoire."); return ""; }
        if (!/^\d+$/.test(s)) { err(label, `chiffres uniquement (« ${s} »).`); return ""; }
        if (s.length > width) { err(label, `${width} chiffres maximum (« ${s} »).`); return ""; }
        return s.padStart(width, "0");
    };

    const numero = digitField("N°", emp["N°"], W.numero, "N°");
    const sens = CPA.RIB_INDICATOR; // virement domestique : toujours un RIB

    let rib = "";
    const rawRib = String(emp["RIB"] ?? "").trim();
    if (typeof emp["RIB"] === "number") {
        err("RIB", "la cellule Excel est au format Nombre : Excel perd les zéros initiaux et les derniers chiffres. Mettez la colonne RIB au format Texte.");
    } else if (/^[A-Za-z]{2}\d{2}/.test(rawRib)) {
        err("RIB", `IBAN détecté (« ${rawRib} ») : le virement domestique CPA n'accepte que le RIB de ${W.rib} chiffres.`);
    } else {
        rib = digitsOf(emp["RIB"]);
        if (!new RegExp(`^\\d{${W.rib}}$`).test(rib)) {
            err("RIB", `${W.rib} chiffres attendus (${rib.length} trouvés : « ${rib} »).`);
        }
    }

    const nom = normalizeText(emp["Nom"]);
    if (nom === "") err("Nom", "champ obligatoire.");
    if (nom.length > W.nom) err("Nom", `${W.nom} caractères maximum (${nom.length}).`);

    const adresse = normalizeText(emp["Adresse"]);
    if (adresse === "") err("Adresse", "champ obligatoire (Annexe 01).");
    if (adresse.length > W.adresse) err("Adresse", `${W.adresse} caractères maximum (${adresse.length}).`);

    const amount = parseAmount(emp["Montant"]);
    if (amount === null) {
        err("Montant", `valeur non numérique (« ${emp["Montant"]} »).`);
    } else if (amount <= 0) {
        err("Montant", "doit être strictement positif.");
    } else if (String(Math.round(amount * 100)).length > W.montant) {
        err("Montant", `dépasse la limite de ${W.montant} chiffres.`);
    }

    const motif = normalizeText(emp["Motif"]);
    if (motif === "") err("Motif", "libellé obligatoire (Annexe 01).");
    if (motif.length > W.motif) err("Motif", `${W.motif} caractères maximum (${motif.length}).`);

    return {
        errors,
        row: { numero, mois, sens, rib, nom, adresse, montant: amount, motif }
    };
}

function validateAll() {
    const headerResult = validateHeader();
    const errors = [...headerResult.errors];
    const warnings = [...headerResult.warnings];
    const rows = [];

    if (employees.length === 0) {
        errors.push("Aucun employé chargé.");
    }

    const seenRib = new Map();
    const seenNumero = new Map();
    const agency = headerResult.header.compte.slice(3, 8);
    employees.forEach((emp, i) => {
        const lineNumber = i + 2; // ligne Excel (1 = en-tête)
        const r = validateRow(emp, lineNumber, headerResult.header.mois);
        errors.push(...r.errors);
        rows.push(r.row);
        if (r.row.rib) {
            if (seenRib.has(r.row.rib)) {
                errors.push(`Ligne ${lineNumber} – RIB : doublon avec la ligne ${seenRib.get(r.row.rib)}.`);
            } else {
                seenRib.set(r.row.rib, lineNumber);
            }
            if (!ribKeyIsValid(r.row.rib)) {
                warnings.push(`Ligne ${lineNumber} – RIB : la clé « ${r.row.rib.slice(18)} » ne correspond pas au calcul (clé RIB). Risque de rejet par la banque.`);
            }
            const isCPA = r.row.rib.startsWith(CPA.BANK_CODE);
            const sameAgency = isCPA && r.row.rib.slice(3, 8) === agency;
            if (!sameAgency && r.row.montant > CPA.OTHER_AGENCY_CEILING) {
                warnings.push(`Ligne ${lineNumber} – Montant : ${r.row.montant.toLocaleString("fr-FR")} DA vers une autre agence/banque, au-dessus de ${CPA.OTHER_AGENCY_CEILING.toLocaleString("fr-FR")} DA : désaccord « plafond » possible côté agence.`);
            }
        }
        if (r.row.numero) {
            if (seenNumero.has(r.row.numero)) {
                errors.push(`Ligne ${lineNumber} – N° : doublon avec la ligne ${seenNumero.get(r.row.numero)} (numéro séquentiel unique).`);
            } else {
                seenNumero.set(r.row.numero, lineNumber);
            }
        }
    });

    return { errors, warnings, rows, header: headerResult.header };
}

// Répartition de la remise : même agence CPA / autres agences CPA / autres banques (bordereau, Annexe 02).
function breakdown(rows, compte) {
    const agency = compte.slice(3, 8);
    const acc = { same: { n: 0, m: 0 }, cpa: { n: 0, m: 0 }, other: { n: 0, m: 0 }, total: { n: 0, m: 0 } };
    rows.forEach(r => {
        const cents = Math.round(r.montant * 100);
        const key = !r.rib.startsWith(CPA.BANK_CODE) ? "other" : (r.rib.slice(3, 8) === agency ? "same" : "cpa");
        acc[key].n++; acc[key].m += cents;
        acc.total.n++; acc.total.m += cents;
    });
    Object.values(acc).forEach(v => { v.m = v.m / 100; });
    return acc;
}

function showErrors(errors, warnings) {
    fillList("errorsCard", "errorsList", "errorsCount", errors);
    fillList("warningsCard", "warningsList", "warningsCount", warnings);
    markRows(errors, warnings);
    setGenerateState(errors.length > 0);
}

// Déduit le statut de chaque bénéficiaire des messages « Ligne N – … » (N = indice + 2, ligne Excel).
function markRows(errors, warnings) {
    rowStatus = employees.map(() => "ok");
    const tag = (messages, status) => messages.forEach(m => {
        const match = /^Ligne (\d+) –/.exec(m);
        if (!match) return;
        const i = Number(match[1]) - 2;
        if (i >= 0 && i < rowStatus.length && rowStatus[i] !== "error") rowStatus[i] = status;
    });
    tag(warnings, "warning");
    tag(errors, "error");
    renderTable();
}

function setGenerateState(blocked) {
    document.getElementById("generateBtn").setAttribute("aria-disabled", blocked ? "true" : "false");
}

function refreshValidation() {
    const v = validateAll();
    showErrors(v.errors, v.warnings);
    return v;
}

// État vide : la zone de dépôt remplace le tableau tant qu'aucun fichier n'est chargé.
function setEmptyState() {
    const empty = employees.length === 0;
    document.getElementById("dropZone").style.display = empty ? "" : "none";
    document.getElementById("tableBox").style.display = empty ? "none" : "";
    document.getElementById("sourceFileView").value = empty ? "" : `${currentSourceName} · ${employees.length} ligne${employees.length > 1 ? "s" : ""}`;
}

function fillList(cardId, listId, countId, items) {
    const card = document.getElementById(cardId);
    const list = document.getElementById(listId);
    const count = document.getElementById(countId);
    if (!card || !list) return;

    if (!items || items.length === 0) {
        card.style.display = "none";
        list.innerHTML = "";
        return;
    }
    count.textContent = items.length;
    list.innerHTML = items.map(e => `<li>${escapeHtml(e)}</li>`).join("");
    card.style.display = "block";
}

// ==========================================
// FONCTIONS MÉTIER (EXCEL & TXT)
// ==========================================
function loadExcelFile(file) {
    const reader = new FileReader();
    reader.onload = function(e) {
        let workbook;
        try {
            workbook = XLSX.read(new Uint8Array(e.target.result), { type: "array" });
        } catch (error) {
            alert("Fichier Excel illisible : " + error.message);
            return;
        }
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const raw = XLSX.utils.sheet_to_json(sheet, { defval: "" });

        // Normalisation des noms de colonnes (espaces parasites) et suppression des lignes vides.
        const rows = raw
            .map(r => {
                const clean = {};
                Object.keys(r).forEach(k => { clean[String(k).trim()] = r[k]; });
                return clean;
            })
            .filter(r => EXCEL_COLUMNS.some(c => String(r[c] ?? "").trim() !== ""));

        if (rows.length === 0) {
            alert("La première feuille ne contient aucune ligne de données.");
            return;
        }

        const missing = EXCEL_COLUMNS.filter(c => !(c in rows[0]));
        if (missing.length > 0) {
            alert("Colonnes manquantes dans le fichier Excel : " + missing.join(", ") +
                  "\nTéléchargez le modèle pour obtenir la structure attendue.");
            return;
        }

        employees = rows;
        sortDirection = {};
        currentTxt = "";
        currentSourceName = file.name || "";
        document.getElementById("previewCard").style.display = "none";

        fillTable();
        setEmptyState();
        updateDashboard();
        refreshValidation();
    };
    reader.readAsArrayBuffer(file);
}

function fillTable(list = employees) {
    const tbody = document.querySelector("#employeeTable tbody");
    tbody.innerHTML = list.map(emp => {
        const status = rowStatus[employees.indexOf(emp)] || "ok";
        return `
        <tr data-status="${status}">
            <td class="status"><span class="dot" title="${status === "ok" ? "Conforme" : status === "warning" ? "Avertissement" : "Erreur"}"></span></td>
            <td class="mono muted">${escapeHtml(emp["N°"])}</td>
            <td class="mono">${escapeHtml(emp["RIB"])}</td>
            <td class="strong">${escapeHtml(emp["Nom"])}</td>
            <td class="muted">${escapeHtml(emp["Adresse"])}</td>
            <td class="num">${escapeHtml(emp["Montant"])}</td>
            <td class="muted">${escapeHtml(emp["Motif"])}</td>
        </tr>`;
    }).join("");
}

// Rend le tableau en respectant le filtre de recherche courant.
function renderTable() {
    const search = document.getElementById("searchInput").value.trim().toLowerCase();
    if (!search) {
        fillTable();
        return;
    }
    fillTable(employees.filter(emp =>
        EXCEL_COLUMNS.some(c => String(emp[c] ?? "").toLowerCase().includes(search))
    ));
}

function formatMoney(value) {
    return Number(value || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function updateDashboard() {
    const setText = (id, text) => { document.getElementById(id).textContent = text; };
    const headerResult = validateHeader();
    const header = headerResult.header;

    setText("nbEmployes", employees.length);
    setText("montantTotal", formatMoney(sumAmounts(employees)));

    // Répartition (bordereau) : uniquement les lignes exploitables.
    let bd = { same: { n: 0, m: 0 }, cpa: { n: 0, m: 0 }, other: { n: 0, m: 0 } };
    if (employees.length > 0) {
        const rows = validateAll().rows.filter(r => r.rib && Number.isFinite(r.montant));
        bd = breakdown(rows, header.compte);
    }
    setText("bdSame", `${bd.same.n} · ${formatMoney(bd.same.m)}`);
    setText("bdCpa", `${bd.cpa.n} · ${formatMoney(bd.cpa.m)}`);
    setText("bdOther", `${bd.other.n} · ${formatMoney(bd.other.m)}`);

    // Nom du fichier VIRM calculé en direct.
    const nameOk = /^\d{8}$/.test(header.date) && /^\d{3}$/.test(header.reference);
    setText("fileNameView", nameOk ? fileNameFor(header) : "VIRM.TXT");

    // Identité dans la navigation.
    const societe = document.getElementById("societe").value.trim();
    setText("navSociete", societe || "Entreprise non configurée");
    const c = header.compte;
    setText("navCompte", c.length === 20 ? `Agence ${c.slice(3, 8)} · Compte ${c.slice(8, 18)} ${c.slice(18)}` : "");

    // Dernière génération sur ce poste.
    const last = readHistory()[0];
    setText("lastGeneration", last
        ? `Dernière génération : ${last.date} à ${last.heure} · ${last.fileName || "VIRM.TXT"} · ${last.employees} opération${last.employees > 1 ? "s" : ""} · ${formatMoney(last.total)} DA`
        : "Aucune génération sur ce poste.");
}

function buildCPA() {
    const { errors, warnings, rows, header } = validateAll();
    showErrors(errors, warnings);
    if (errors.length > 0) {
        throw new Error(`${errors.length} erreur(s) bloquante(s). Corrigez le fichier Excel ou les paramètres (voir la liste des erreurs).`);
    }

    const W = CPA.W;
    const total = rows.reduce((acc, r) => acc + Math.round(r.montant * 100), 0) / 100;

    let txt = "";

    const headerLine =
        padRight(CPA.HEADER_PREFIX + header.compte, W.headerKey) +
        padRight(header.societe, W.societe) +
        padRight(header.adresse, W.adresseSociete) +
        header.date +
        header.reference +
        String(rows.length).padStart(W.nbLignes, "0") +
        formatAmount(total, W.total);
    txt += fixLine(headerLine, CPA.HEADER_LINE, "en-tête") + CPA.EOL;

    rows.forEach((r, i) => {
        const line =
            padRight(r.numero + r.mois + r.sens + r.rib, W.detailKey) +
            padRight(r.nom, W.nom) +
            padRight(r.adresse, W.adresse) +
            formatAmount(r.montant, W.montant) +
            padRight(r.motif, W.motif);
        txt += fixLine(line, CPA.DETAIL_LINE, `détail ${i + 1}`) + CPA.EOL;
    });

    txt += fixLine(CPA.FOOTER, CPA.FOOTER_LINE, "fin");

    currentFileName = fileNameFor(header);

    return txt;
}

// Le nom du fichier doit commencer par VIRM en capitales (guide agence, chargement sur support).
function fileNameFor(header) {
    return `VIRM${header.date}${header.reference}.TXT`;
}

// Garde-fou : une ligne ne doit jamais dépasser la largeur fixée par la spécification.
function fixLine(line, width, label) {
    if (line.length > width) {
        throw new Error(`Erreur interne : la ligne ${label} fait ${line.length} caractères (max ${width}).`);
    }
    return line.padEnd(width, " ");
}

function previewTxt() {
    if (employees.length === 0) {
        alert("Chargez un fichier Excel");
        return;
    }

    try {
        currentTxt = buildCPA();
        openPreview(currentTxt);
    } catch (error) {
        alert(error.message);
    }
}

// L'aperçu est sous le tableau : on l'amène à l'écran, sinon rien ne semble se passer sur une longue remise.
function openPreview(txt) {
    const card = document.getElementById("previewCard");
    card.style.display = "block";
    document.getElementById("previewText").value = txt;
    card.scrollIntoView({ block: "start", behavior: "auto" });
}

function downloadTxt() {
    if (employees.length === 0) {
        alert("Chargez un fichier Excel");
        return;
    }

    try {
        // Toujours reconstruire le TXT pour prendre en compte les dernières données.
        currentTxt = buildCPA();
    } catch (error) {
        alert(error.message);
        return;
    }

    const blob = new Blob([currentTxt], { type: "text/plain;charset=us-ascii" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = currentFileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);

    saveHistory();
}

function clearApp() {
    employees = [];
    rowStatus = [];
    currentTxt = "";
    currentSourceName = "";
    sortDirection = {};
    document.getElementById("searchInput").value = "";
    fillTable();
    showErrors([], []);
    document.getElementById("previewCard").style.display = "none";
    setEmptyState();
    updateDashboard();
}

function filterTable() {
    renderTable();
}

function toggleTheme() {
    document.body.classList.toggle("dark");
}

function downloadTemplate() {
    const ws = XLSX.utils.aoa_to_sheet([
        EXCEL_COLUMNS,
        ["1", "00400000012345678915", "NOM PRENOM", "CITE EXEMPLE SETIF", "10000", "SALAIRE NOVEMBRE 2026"]
    ]);

    // Colonnes N° et RIB forcées en texte pour conserver les zéros initiaux.
    ["A", "B"].forEach(col => {
        const cell = ws[col + "2"];
        if (cell) { cell.t = "s"; cell.z = "@"; }
    });
    ws["!cols"] = [{ wch: 6 }, { wch: 24 }, { wch: 30 }, { wch: 40 }, { wch: 12 }, { wch: 30 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "MODELE CPA");
    XLSX.writeFile(wb, "MODELE_CPA.xlsx");
}

// ==========================================
// TRI DES COLONNES
// ==========================================
document.querySelectorAll("#employeeTable th[data-col]").forEach(th => {
    th.addEventListener("click", () => sortTable(th.dataset.col));
});

function sortTable(column) {
    if (!sortDirection[column]) {
        sortDirection[column] = "asc";
    } else {
        sortDirection[column] = sortDirection[column] === "asc" ? "desc" : "asc";
    }

    const dir = sortDirection[column] === "asc" ? 1 : -1;
    employees.sort((a, b) => {
        let valueA = a[column] ?? "";
        let valueB = b[column] ?? "";

        if (column === "Montant") {
            valueA = parseAmount(valueA) ?? 0;
            valueB = parseAmount(valueB) ?? 0;
            return (valueA - valueB) * dir;
        }
        return String(valueA).localeCompare(String(valueB), "fr", { numeric: true }) * dir;
    });

    // L'ordre détermine les numéros de ligne du fichier : la validation est recalculée.
    refreshValidation();
}

// ==========================================
// HISTORIQUE LOCALSTORAGE
// ==========================================
function readHistory() {
    try {
        return JSON.parse(localStorage.getItem("cpaHistory") || "[]");
    } catch (e) {
        return [];
    }
}

function saveHistory() {
    const history = readHistory();

    history.unshift({
        date: new Date().toLocaleDateString("fr-FR"),
        heure: new Date().toLocaleTimeString("fr-FR"),
        reference: String(document.getElementById("reference").value).padStart(3, "0"),
        employees: employees.length,
        total: sumAmounts(employees),
        fileName: currentFileName,
        txt: currentTxt
    });

    history.splice(20);
    localStorage.setItem("cpaHistory", JSON.stringify(history));
    loadHistory();
}

function loadHistory() {
    const tbody = document.querySelector("#historyTable tbody");
    if (!tbody) return;

    const history = readHistory();
    tbody.innerHTML = history.map((item, index) => `
        <tr>
            <td>${escapeHtml(item.date)}</td>
            <td>${escapeHtml(item.heure)}</td>
            <td class="mono">${escapeHtml(item.reference)}</td>
            <td class="mono">${escapeHtml(item.fileName || "")}</td>
            <td class="num">${escapeHtml(item.employees)}</td>
            <td class="num">${formatMoney(item.total)}</td>
            <td>
                <button class="btn" type="button" data-index="${index}" data-action="view">Voir</button>
                <button class="btn ghost" type="button" data-index="${index}" data-action="delete">Supprimer</button>
            </td>
        </tr>`).join("");
    if (history.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="muted">Aucune génération enregistrée sur ce poste.</td></tr>`;
    }
    if (document.getElementById("lastGeneration")) updateDashboard();
}

document.querySelector("#historyTable tbody").addEventListener("click", e => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const index = Number(btn.dataset.index);
    if (btn.dataset.action === "view") showHistory(index);
    if (btn.dataset.action === "delete") deleteHistoryItem(index);
});

function showHistory(index) {
    const history = readHistory();
    if (!history[index]) return;
    showView("remise");
    openPreview(history[index].txt);
}

function clearHistory() {
    if (confirm("Supprimer tout l'historique ?")) {
        localStorage.removeItem("cpaHistory");
        loadHistory();
    }
}

function deleteHistoryItem(index) {
    if (!confirm("Supprimer cette génération ?")) return;

    const history = readHistory();
    history.splice(index, 1);
    localStorage.setItem("cpaHistory", JSON.stringify(history));
    loadHistory();
}

// ==========================================
// EXPORT PDF (BORDEREAU + LISTE DES BÉNÉFICIAIRES)
// ==========================================
function formatDA(value) {
    const parts = Number(value).toFixed(2).split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    return parts.join(".");
}

async function exportBorderauPDF() {
    if (employees.length === 0) {
        alert("Chargez un fichier Excel");
        return;
    }

    const { errors, warnings, rows, header } = validateAll();
    showErrors(errors, warnings);
    if (errors.length > 0) {
        alert(`${errors.length} erreur(s) bloquante(s). Le bordereau doit correspondre à un fichier TXT valide.`);
        return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF("p", "mm", "a4");

    currentFileName = fileNameFor(header);

    // Logo : ajusté dans une boîte de 45 x 22 mm en conservant ses proportions.
    const img = document.getElementById("companyLogo");
    if (img && img.complete && img.naturalWidth > 0) {
        const boxW = 45, boxH = 22;
        const ratio = Math.min(boxW / img.naturalWidth, boxH / img.naturalHeight);
        const w = img.naturalWidth * ratio, hgt = img.naturalHeight * ratio;
        try { doc.addImage(img, "PNG", 195 - w, 8 + (boxH - hgt) / 2, w, hgt); } catch (e) { /* logo facultatif */ }
    }

    const societe = document.getElementById("societe")?.value || "";
    const adresse = document.getElementById("adresseSociete")?.value || "";
    const email = document.getElementById("emailSociete")?.value || "";
    const rc = document.getElementById("rcSociete")?.value || "";
    const nif = document.getElementById("nifSociete")?.value || "";
    const art = document.getElementById("artSociete")?.value || "";
    const nis = document.getElementById("nisSociete")?.value || "";
    const compte = header.compte;
    const reference = header.reference;
    const d = header.date;
    const dateExec = `${d.slice(6, 8)}/${d.slice(4, 6)}/${d.slice(0, 4)}`;
    const codeAgence = compte.slice(3, 8);
    const bd = breakdown(rows, compte);

    /* ---------------- PAGE 1 : BORDEREAU (Annexe 02) ---------------- */
    doc.setFontSize(13);
    doc.text(societe, 15, 15);
    doc.setFontSize(9);
    doc.text(adresse, 15, 21);
    if (email) doc.text(email, 15, 26);
    doc.text(`RC : ${rc}`, 15, 33);
    doc.text(`ART : ${art}`, 80, 33);
    doc.text(`NIF : ${nif}`, 15, 38);
    doc.text(`NIS : ${nis}`, 80, 38);

    doc.setFontSize(13);
    doc.rect(25, 46, 160, 18);
    doc.text("BORDEREAU DE REMISE DE VIREMENTS EDI", 105, 53, { align: "center" });
    doc.text("A DISTANCE / SUR SUPPORT ELECTRONIQUE", 105, 60, { align: "center" });

    doc.setFontSize(11);
    const lines = [
        ["Nom et Prénom / Raison Sociale", societe],
        ["Agence de Domiciliation", "CPA"],
        ["Code Agence de Domiciliation", codeAgence],
        ["Compte à Débiter", `${compte.slice(0, 18)}     Clé : ${compte.slice(18)}`],
        ["Référence de la Remise", reference],
        ["Date d'exécution", dateExec],
        ["Nom du fichier", currentFileName]
    ];
    let y = 78;
    lines.forEach(([label, value]) => {
        doc.setFont(undefined, "bold");
        doc.text(label + " :", 20, y);
        doc.setFont(undefined, "normal");
        doc.rect(95, y - 5.5, 100, 8);
        doc.text(String(value), 98, y);
        y += 11;
    });

    // Répartition même agence / autres agences CPA / autres banques (Annexe 02)
    doc.autoTable({
        startY: y + 4,
        margin: { left: 20, right: 15 },
        head: [["", "Même Agence CPA", "Autres Agences CPA", "Autres Banques", "Total"]],
        body: [
            ["Montant (en Dinars)", formatDA(bd.same.m), formatDA(bd.cpa.m), formatDA(bd.other.m), formatDA(bd.total.m)],
            ["Nombre d'opérations", String(bd.same.n), String(bd.cpa.n), String(bd.other.n), String(bd.total.n)]
        ],
        styles: { fontSize: 9, halign: "right", lineColor: [0, 0, 0], lineWidth: 0.2 },
        headStyles: { fillColor: [230, 230, 230], textColor: 0, halign: "center" },
        columnStyles: { 0: { halign: "left", fontStyle: "bold" } },
        theme: "grid"
    });

    const afterTable = doc.lastAutoTable.finalY + 20;
    doc.setFontSize(11);
    doc.text("Fait à : ............................   Le : ............................", 95, afterTable);
    doc.text("Signature(s) du client et cachet", 95, afterTable + 8);
    doc.setFontSize(10);
    doc.text("Pièces jointes :", 20, afterTable + 30);
    doc.text("1/- Ordre de virement (fichier " + currentFileName + ")", 25, afterTable + 36);
    doc.text("2/- Liste des bénéficiaires", 25, afterTable + 42);

    /* ---------------- PAGE 2 : LISTE DES BÉNÉFICIAIRES ---------------- */
    doc.addPage();

    doc.setFontSize(14);
    doc.text("LISTE DES BENEFICIAIRES", 105, 18, { align: "center" });
    doc.setFontSize(10);
    doc.text(`${societe}   —   Référence : ${reference}   —   Date : ${dateExec}   —   ${bd.total.n} opération(s)   —   Total : ${formatDA(bd.total.m)} DA`, 105, 26, { align: "center" });

    const body = rows.map(r => [
        r.numero,
        r.rib,
        r.nom,
        r.adresse,
        formatDA(r.montant),
        r.motif
    ]);

    doc.autoTable({
        startY: 34,
        head: [["N°", "RIB", "Nom & Prénom", "Adresse", "Montant (DA)", "Libellé"]],
        body,
        foot: [["", "", "", "Total", formatDA(bd.total.m), ""]],
        margin: { left: 12, right: 12 },
        styles: { fontSize: 7.5, overflow: "linebreak", cellPadding: 1.5 },
        headStyles: { fillColor: [237, 28, 36] },
        footStyles: { fillColor: [230, 230, 230], textColor: 0, fontStyle: "bold" },
        columnStyles: {
            0: { cellWidth: 13 },
            1: { cellWidth: 33 },
            2: { cellWidth: 40 },
            3: { cellWidth: 44 },
            4: { cellWidth: 22, halign: "right" },
            5: { cellWidth: 34 }
        }
    });

    const pageCount = doc.internal.getNumberOfPages();
    for (let i = 2; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(9);
        doc.text(`Page ${i - 1}/${pageCount - 1}`, 195, 290, { align: "right" });
    }

    doc.save(`Bordereau_${currentFileName.replace(/\.TXT$/i, "")}.pdf`);
}

// Service Worker (PWA) : uniquement en http(s), pas dans Electron (file://).
if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("service-worker.js").catch(err => {
        console.warn("Service Worker non enregistré :", err);
    });
}
