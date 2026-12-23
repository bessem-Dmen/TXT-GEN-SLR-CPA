# CPA TXT Generator by BeSSeM

Génère, à partir d'un fichier Excel, le fichier de virement de masse au format **TXT à largeur fixe** attendu par la banque CPA (virements de salaires), ainsi que le bordereau de remise en PDF.

Le format est celui de l'**Annexe 01** du « Guide de l'abonné – Service de transfert de fichiers de Virements EDI » (CPA, DGA.MSI / D.E.R.I, mise à jour du 23/04/2012) ; le bordereau PDF suit l'**Annexe 02** du même guide.

L'application est un site statique (HTML/CSS/JS, aucun serveur) : elle fonctionne dans un navigateur, en PWA hors ligne, ou empaquetée en application Windows (`.exe`) avec Electron.

> **Ce dépôt ne contient aucune donnée d'entreprise.** Les paramètres (compte CPA, raison sociale, NIF, NIS, RC, ART…) se saisissent dans l'application et sont enregistrés uniquement sur l'appareil (stockage local). Ne jamais les mettre en dur dans le code.

## Interface

L'application est organisée en trois vues, accessibles par le menu latéral :

- **Nouvelle remise** (vue par défaut) : référence, date de remise, mois de salaire, fichier Excel, compteurs (opérations, total, répartition même agence / autres agences CPA / autres banques), erreurs et avertissements, tableau des bénéficiaires avec un **statut par ligne** (vert : conforme, orange : avertissement, rouge : erreur), aperçu du TXT et actions (Aperçu TXT, Bordereau PDF, Générer le TXT). Tant qu'aucun fichier n'est chargé, la zone de dépôt occupe la place du tableau. Le nom du fichier `VIRM…TXT` qui sera produit est affiché en permanence dans la barre de titre.
- **Historique** : les 20 dernières générations de ce poste ; « Voir » affiche le TXT tel qu'il a été téléchargé.
- **Identité de l'entreprise** : compte CPA à débiter, raison sociale, adresse, email, RC, NIF, ART, NIS et logo. Ces données ne quittent jamais l'appareil.

Le bouton **Générer le TXT** apparaît grisé tant qu'une erreur bloquante subsiste ; un clic explique le blocage. Un mode sombre est disponible (icône lune). Sous 1100 px de large, le menu se réduit aux icônes.

L'interface utilise les polices système Calibri (texte) et Times New Roman (titres et grands chiffres), présentes sur Windows ; sur un autre système, le navigateur prend leurs équivalents (Carlito, Liberation Serif). L'aperçu du TXT reste en chasse fixe (Consolas) pour vérifier les largeurs à l'œil.

## Utilisation

1. Ouvrir `index.html` (ou l'application de bureau).
2. Dans **Identité de l'entreprise**, renseigner le compte CPA, la raison sociale, l'adresse et les identifiants, choisir le **logo** (PNG ou JPG), puis **Enregistrer** (une seule fois par poste). Le logo apparaît dans le menu et sur le bordereau PDF.
3. **Modèle Excel** (menu latéral) : télécharger le modèle, le remplir, puis le déposer dans la zone d'import de la vue **Nouvelle remise** (ou **Parcourir**).
4. Corriger les éventuelles **erreurs bloquantes** affichées (ligne et champ en cause) ; la ligne concernée est surlignée dans le tableau.
5. **Aperçu TXT**, puis **Générer le TXT** → `VIRMAAAAMMJJRRR.TXT`. Le **Bordereau PDF** reprend les mêmes données.

### Colonnes du fichier Excel

| Colonne   | Format attendu                                   | Largeur TXT |
|-----------|--------------------------------------------------|-------------|
| `N°`      | numéro d'ordre : `1`, `2`, … (zéros ajoutés à gauche : `000001`) | 6 |
| `RIB`     | **20 chiffres, colonne au format Texte** (IBAN refusé) | 20     |
| `Nom`     | obligatoire                                       | 50          |
| `Adresse` | **obligatoire**                                   | 70          |
| `Montant` | en DA, `1500`, `1500.50` ou `1 500,50`            | 15 (centimes) |
| `Motif`   | libellé de l'opération, **obligatoire**           | 70          |

Le **mois de salaire** (MMAA dans le numéro d'ordre) et l'indicateur RIB (`1`) ne sont plus des colonnes : le mois se choisit dans l'application, indépendamment de la date de remise, et l'indicateur est constant. Les anciens fichiers à huit colonnes (`Mois`, `Sens`) restent acceptés, ces deux colonnes sont ignorées.

⚠️ Dans Excel, une colonne `RIB` au format **Nombre** perd les zéros initiaux et les derniers chiffres (Excel ne conserve que 15 chiffres significatifs). L'application refuse une cellule RIB numérique pour cette raison. Le modèle fourni force le format Texte.

## Règles de validation

Aucune valeur n'est tronquée silencieusement : toute donnée hors format est une **erreur bloquante** et le TXT n'est pas généré.

- Compte CPA : 20 chiffres commençant par `004` (code banque CPA). Référence : 1 à 999. Date : obligatoire.
- Société, adresse société, nom, adresse et libellé de chaque bénéficiaire : obligatoires (champs « O » de l'Annexe 01).
- Longueurs maximales ci-dessus respectées pour chaque champ.
- RIB : exactement 20 chiffres, pas de doublon dans la remise. `N°` : pas de doublon.
- `Sens` : `1` uniquement (l'IBAN, valeur `2`, n'est pas pris en charge : le préfixe IBAN est toujours à blanc).
- Montant : numérique, strictement positif.

**Avertissements** (n'empêchent pas la génération, mais risquent d'être relevés par la banque) :

- clé RIB incohérente (calcul `97 − ((agence + compte) × 100 mod 97)`, vérifié sur un RIB réel) ;
- opération de plus de 100 000 DA vers une autre agence ou une autre banque (désaccord « plafond » signalé par le système agence).

Le fichier produit se nomme `VIRM` + date `AAAAMMJJ` + référence, par exemple `VIRM20261221007.TXT` : le guide agence impose un nom commençant par `VIRM` en capitales pour le chargement sur support.
- Les textes sont convertis en **majuscules ASCII sans accents** (`É` → `E`, `°` → espace) : le format est à largeur fixe, un caractère doit valoir un octet.

## Format du fichier TXT (spécification CPA)

Fins de ligne `CRLF`. Encodage ASCII.

**Ligne d'en-tête — 220 caractères**

| Position | Larg. | Contenu |
|---------:|------:|---------|
| 1–4      | 4     | `VIRM` |
| 5–7      | 3     | Code banque du donneur d'ordre : `004` |
| 8–10     | 3     | Nature et type d'opération : `010` (virement domestique clientèle) |
| 11       | 1     | Nature des fonds : `0` (dinars) |
| 12       | 1     | Indicateur RIB/IBAN : `1` |
| 13–32    | 20    | RIB du donneur d'ordre (compte CPA) |
| 33–36    | 4     | Préfixe IBAN : blancs |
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
| 1–10     | 10    | Numéro d'ordre : séquentiel `N°`(6) + mois de salaire `MMAA`(4) |
| 11       | 1     | Indicateur RIB/IBAN : `1` |
| 12–31    | 20    | RIB du bénéficiaire |
| 32–35    | 4     | Préfixe IBAN : blancs |
| 36–85    | 50    | Nom |
| 86–155   | 70    | Adresse |
| 156–170  | 15    | Montant en centimes, zéros à gauche |
| 171–240  | 70    | Libellé (`Motif`) |
| 241–320  | 80    | Espaces (filler) |

**Ligne de fin — 100 caractères** : `FVIR` + 96 espaces.

### Bordereau PDF (Annexe 02)

Page 1 : raison sociale, agence et code agence de domiciliation, compte à débiter avec clé séparée, référence, date d'exécution, nom du fichier, puis le tableau **Montant / Nombre d'opérations** réparti en *Même agence CPA / Autres agences CPA / Autres banques / Total*, la zone de signature et cachet, et les pièces jointes. Pages suivantes : liste des bénéficiaires.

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

**Personnalisation pour votre entreprise** : le logo et les paramètres société se saisissent dans l'application au premier lancement et restent sur le poste. Rien n'est à modifier dans le code. Seule l'icône de l'exécutable (`logo-512.png`) se change avant `npm run dist:win`, sur le poste de build et sans commit.

Les paramètres société sont conservés dans le profil Windows de l'utilisateur (`%APPDATA%\cpa-txt-generator`). Les téléchargements (TXT, PDF, modèle) ouvrent une boîte « Enregistrer sous ».

## Tests

```bash
npm test
```

Les tests (`tests/format.test.js`) chargent l'application dans Chromium via Playwright, importent des fichiers Excel générés à la volée et vérifient : longueurs 220/320/100, CRLF, ASCII pur, totaux en centimes, normalisation des accents, cellules Excel numériques, détection de chaque règle de validation, blocage de la génération en cas d'erreur, statut par ligne (y compris après filtre et tri), état vide, consultation de l'historique, persistance des paramètres et du logo, et absence de données société dans le code.

Prérequis : `npm install` puis `npx playwright install chromium`, et `python3` (serveur de fichiers local).

## Bibliothèques embarquées (`vendor/`)

- SheetJS `xlsx` 0.18.5 (Apache-2.0) — lecture/écriture Excel
- `jspdf` 2.5.1 (MIT) et `jspdf-autotable` 3.8.2 (MIT) — bordereau PDF

Embarquées localement pour fonctionner hors ligne et dans l'application de bureau.
