# Modèle Excel simplifié (2.4.0) — conception

**Demande** (utilisateur, 23/12/2026) : les colonnes `Mois` et `Sens` du modèle Excel sont
déductibles ; le motif resterait à vérifier auprès de la banque (15 caractères ?).

**Décisions**
- `Sens` supprimé : indicateur RIB toujours `1`. Un IBAN dans la colonne RIB est refusé avec
  un message explicite (virement domestique = RIB 20 chiffres).
- `Mois` supprimé du fichier : champ **Mois de salaire** (`<input type="month">`) dans la vue
  Nouvelle remise, indépendant de la date de remise, conservé d'une session à l'autre
  (il change une fois par mois), mois courant par défaut. Obligatoire : son absence bloque.
- `N°` reste saisi par l'utilisateur (`1`, `2`, …), complété à 6 chiffres par l'application.
- Compatibilité : les fichiers à 8 colonnes restent acceptés, `Mois` et `Sens` ignorés.
- Motif : 70 caractères, conformément à l'Annexe 01 ; non modifié faute de confirmation.
- Le format du fichier TXT ne change pas.
