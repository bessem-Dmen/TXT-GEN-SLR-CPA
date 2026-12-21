# CPA TXT Generator

Génère, à partir d'un fichier Excel, le fichier de virement de masse au format **TXT à largeur fixe** attendu par la banque CPA (virements de salaires), ainsi que le bordereau de remise en PDF.

L'application est un site statique (HTML/CSS/JS, aucun serveur) : elle fonctionne dans un navigateur, en PWA hors ligne, ou empaquetée en application Windows (`.exe`) avec Electron.

> **Ce dépôt ne contient aucune donnée d'entreprise.** Les paramètres (compte CPA, raison sociale, NIF, NIS, RC, ART…) se saisissent dans l'application et sont enregistrés uniquement sur l'appareil (stockage local). Ne jamais les mettre en dur dans le code.

## Utilisation

1. Ouvrir `index.html` (ou l'application de bureau).
2. Renseigner les **Paramètres CPA** puis cliquer **Enregistrer les paramètres** (une seule fois par poste).
3. **Télécharger le modèle Excel**, le remplir, puis le déposer dans la zone d'import.
4. Corriger les éventuelles **erreurs bloquantes** affichées (ligne et champ en cause).
5. **Prévisualiser**, puis **Télécharger TXT** → `CPA_BANQUE.TXT`. Le **Bordereau PDF** reprend les mêmes données.

### Colonnes du fichier Excel

| Colonne   | Format attendu                                   | Largeur TXT |
|-----------|--------------------------------------------------|-------------|
| `N°`      | numéro d'ordre, chiffres (zéros ajoutés à gauche) | 6           |
| `Mois`    | `MMAA` (ex. `1126` = novembre 2026)               | 4           |
| `Sens`    | 1 chiffre                                         | 1           |
| `RIB`     | **20 chiffres, colonne au format Texte**          | 20          |
| `Nom`     | obligatoire                                       | 50          |
| `Adresse` | facultatif                                        | 70          |
| `Montant` | en DA, `1500`, `1500.50` ou `1 500,50`            | 15 (centimes) |
| `Motif`   | facultatif                                        | 15          |

⚠️ Dans Excel, une colonne `RIB` au format **Nombre** perd les zéros initiaux et les derniers chiffres (Excel ne conserve que 15 chiffres significatifs). L'application refuse une cellule RIB numérique pour cette raison. Le modèle fourni force le format Texte.

## Règles de validation

Aucune valeur n'est tronquée silencieusement : toute donnée hors format est une **erreur bloquante** et le TXT n'est pas généré.

- Compte CPA : 20 chiffres. Référence : 1 à 999. Date : obligatoire.
- Longueurs maximales ci-dessus respectées pour chaque champ.
- RIB : exactement 20 chiffres, pas de doublon dans la remise.
- Montant : numérique, strictement positif.
- Les textes sont convertis en **majuscules ASCII sans accents** (`É` → `E`, `°` → espace) : le format est à largeur fixe, un caractère doit valoir un octet.

## Format du fichier TXT (spécification CPA)

Fins de ligne `CRLF`. Encodage ASCII.

**Ligne d'en-tête — 220 caractères**

| Position | Larg. | Contenu |
|---------:|------:|---------|
| 1–36     | 36    | `VIRM00401001` + compte CPA (20), complété par des espaces |
| 37–86    | 50    | Raison sociale |
| 87–156   | 70    | Adresse société |
| 157–164  | 8     | Date de virement `AAAAMMJJ` |
| 165–167  | 3     | Référence de la remise |
| 168–173  | 6     | Nombre de lignes de détail |
| 174–189  | 16    | Montant total en centimes, zéros à gauche |
| 190–220  | 31    | Espaces |

**Ligne de détail (une par bénéficiaire) — 320 caractères**

| Position | Larg. | Contenu |
|---------:|------:|---------|
| 1–35     | 35    | `N°`(6) + `Mois`(4) + `Sens`(1) + `RIB`(20), complété par des espaces |
| 36–85    | 50    | Nom |
| 86–155   | 70    | Adresse |
| 156–170  | 15    | Montant en centimes, zéros à gauche |
| 171–185  | 15    | Motif |
| 186–320  | 135   | Espaces |

**Ligne de fin — 100 caractères** : `FVIR` complété par des espaces.

Les largeurs et positions sont définies dans l'objet `CPA` en tête de `app.js`.

## Application Windows (.exe)

Prérequis : [Node.js](https://nodejs.org) LTS sur un poste Windows.

```bash
npm install
npm run dist:win
```

Produit dans `dist/` :
- `CPA TXT Generator Setup 2.1.0.exe` : installateur (NSIS) ;
- `CPA-TXT-Generator-2.1.0-portable.exe` : exécutable portable, sans installation.

Pour tester sans empaqueter : `npm start`.

**Personnalisation pour votre entreprise** (à faire sur le poste de build, pas dans ce dépôt public) : remplacer `logo.png` (en-tête et bordereau PDF, format paysage), `logo-192.png` et `logo-512.png` (icônes) par votre logo, puis lancer `npm run dist:win`. Les paramètres société se saisissent dans l'application au premier lancement.

Les paramètres société sont conservés dans le profil Windows de l'utilisateur (`%APPDATA%\cpa-txt-generator`). Les téléchargements (TXT, PDF, modèle) ouvrent une boîte « Enregistrer sous ».

## Tests

```bash
npm test
```

Les tests (`tests/format.test.js`) chargent l'application dans Chromium via Playwright, importent des fichiers Excel générés à la volée et vérifient : longueurs 220/320/100, CRLF, ASCII pur, totaux en centimes, normalisation des accents, cellules Excel numériques, détection de chaque règle de validation, blocage de la génération en cas d'erreur, persistance des paramètres et absence de données société dans le code.

Prérequis : `npm install` puis `npx playwright install chromium`, et `python3` (serveur de fichiers local).

## Bibliothèques embarquées (`vendor/`)

- SheetJS `xlsx` 0.18.5 (Apache-2.0) — lecture/écriture Excel
- `jspdf` 2.5.1 (MIT) et `jspdf-autotable` 3.8.2 (MIT) — bordereau PDF

Embarquées localement pour fonctionner hors ligne et dans l'application de bureau.
