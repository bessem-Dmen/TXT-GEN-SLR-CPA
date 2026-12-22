# Nouvelle interface « Poste de travail » (Option B)

Date : 2026-12-22. Statut : en attente d'approbation.

## Intention

Remplacer la page unique actuelle (cartes empilées, rouge partout, emojis) par une
interface de poste de travail : navigation latérale sombre, zone de contenu claire et
dense, tableau des bénéficiaires au centre, validation visible ligne par ligne.
Choisie par l'utilisateur parmi trois directions (A flux guidé, B poste de travail,
C épuré) présentées sur le canvas de design.

## Objectifs

- Un écran de travail = une remise : référence, date, fichier source, chiffres clés,
  erreurs, tableau, actions, sans défilement inutile sur un écran 1280×800.
- L'identité de l'entreprise (compte, raison sociale, adresse, RC, NIF, ART, NIS,
  email, logo) sort de l'écran principal : vue « Identité de l'entreprise ».
- Les erreurs et avertissements apparaissent à la fois en bandeau et sur la ligne
  concernée du tableau.
- Le rouge CPA n'est utilisé que pour les erreurs ; le bleu `#0F4C81` porte l'action
  principale et la navigation active.

## Non-objectifs

- Aucune modification du format TXT, du bordereau PDF, de la validation ou du stockage.
- Pas de nouveau framework : HTML, CSS, JS vanilla, comme aujourd'hui.
- Pas de refonte du mode sombre : il reste disponible (bouton dans la barre), styles
  adaptés aux nouveaux composants, sans travail de design dédié.

## Anti-objectifs

- Casser les tests Playwright existants : tous les identifiants DOM qu'ils utilisent
  sont conservés (`compte`, `societe`, `adresseSociete`, `reference`, `dateVirement`,
  `excelFile`, `employeeTable`, `previewBtn`, `previewText`, `generateBtn`, `pdfBtn`,
  `clearBtn`, `errorsCard`, `errorsList`, `warningsCard`, `warningsList`,
  `saveSettingsBtn`, `logoFile`, `logoPreview`, `removeLogoBtn`).
- Introduire une donnée de l'entreprise dans le dépôt public.

## Contraintes

- Fenêtre Electron 1280×860 ; la mise en page doit tenir sans barre de défilement
  horizontale à 1280 px et rester utilisable à 1024 px (menu réduit aux icônes).
- Polices : IBM Plex Sans et IBM Plex Mono, embarquées dans `vendor/fonts/`
  (hors ligne, comme les bibliothèques JS). Repli système si absentes.
- Le tableau reste un `<table>` natif trié par clic sur les en-têtes (comportement
  actuel conservé).

## Approches envisagées

1. **Restyler sans toucher au HTML** (CSS seul). Impossible : la navigation latérale,
   les vues et la colonne de statut par ligne exigent une nouvelle structure.
2. **Réécrire index.html + style.css, app.js inchangé sauf greffes** (retenue).
   Le JS existant est conservé ; on ajoute un routeur de vues (afficher/masquer
   trois sections), le marquage des lignes en erreur/avertissement, et le remplissage
   des nouveaux compteurs. Les identifiants DOM existants sont gardés tels quels.
3. **Réécrire l'application en composants** (framework). Rejetée : coût élevé,
   aucun gain fonctionnel, tests à refaire.

## Ce qui a été décidé

- **Structure** : `<nav>` latérale 220 px (logo, raison sociale, agence + compte,
  entrées : Nouvelle remise, Historique, Identité de l'entreprise, Modèle Excel ;
  pied : « Format CPA Virement EDI · Annexe 01 »), puis zone de contenu avec trois vues.
- **Vue Nouvelle remise** (par défaut) : barre de titre (« Remise de virements »,
  nom du fichier VIRM calculé en direct, boutons Aperçu TXT, Bordereau PDF, Générer
  le TXT) ; bandeau de 5 compteurs (opérations, total, même agence, autres agences
  CPA, autres banques, chacun avec montant et nombre) ; ligne de paramètres
  (référence, date de remise, fichier Excel avec bouton Parcourir, filtre) ; bandeaux
  erreurs / avertissements (les cartes actuelles, restylées, listes dépliables) ;
  tableau avec une première colonne de statut (point vert / rouge / orange) et fond
  de ligne coloré ; aperçu TXT dans un panneau repliable sous le tableau ; pied de
  page « Dernière génération : … » tiré de l'historique.
- **État vide** : quand aucun fichier n'est chargé, la zone du tableau affiche la
  zone de dépôt actuelle (glisser-déposer ou cliquer) et le bouton Modèle Excel.
- **Vue Historique** : le tableau actuel, restylé, avec son bouton de suppression.
- **Vue Identité de l'entreprise** : le formulaire actuel (tous les champs, logo,
  Enregistrer, Réinitialiser, statut) sur deux colonnes, avec le rappel « conservé
  sur ce poste uniquement ».
- **Bouton Générer** : désactivé visuellement tant que des erreurs bloquantes
  existent (le garde-fou JS actuel reste).
- **Marquage des lignes** : `validateAll` renvoie déjà des messages préfixés
  « Ligne N – » ; on en déduit l'ensemble des numéros de ligne en erreur et en
  avertissement pour poser une classe sur chaque `<tr>`. Pas de changement de la
  logique de validation.

## Laissé au constructeur

- Largeurs exactes des colonnes, espacements, états survol/focus.
- Comportement du menu à 1024 px (icônes seules ou menu repliable).
- Styles du mode sombre pour les nouveaux composants.
- Icônes SVG inline (pas d'emoji, pas de bibliothèque d'icônes).

## Vérification

- Les six groupes de tests Playwright passent sans modification des assertions
  (seuls des sélecteurs de navigation peuvent être ajoutés pour atteindre la vue
  Identité).
- Captures d'écran à 1280×800 et 1024×768 des trois vues et de l'état vide,
  comparées à la maquette Option B.
