# Données santé — qui prend quoi

Ce dossier contient les données médicales du prototype, fournies et validées par **Gerson** (référent médical).
Ne jamais modifier une valeur sans son accord (via Jérôme).

Notices techniques à jour : **`sql/README.md`** (base, référentiels, ordre des scripts)
et **`INTEGRATION_DEV.md`** (contrats, vues, parcours, WhatsApp).

## Ce qu'il y a dans `donnees_sante/`

| Fichier | Contenu | Qui le prend |
|---|---|---|
| `calendrier_pev.csv` | Calendrier vaccinal du Togo : 23 doses en 9 contacts (naissance → 15 mois), validé | **Cherif** et **Blaise** |
| `oms_poids_age_filles.csv`, `oms_poids_age_garcons.csv` | Tables OMS poids pour l'âge, 0 à 60 mois (61 lignes, colonnes `Month, L, M, S, SD3neg … SD3`) | **Cherif** et **Blaise** |
| `oms_taille_age_0_2ans_filles.csv`, `oms_taille_age_2_5ans_filles.csv` (idem `_garcons`) | Tables OMS taille pour l'âge (0-2 ans couché, 2-5 ans debout), même format que le poids | **Cherif** et **Blaise** |
| `oms_imc_age_0_2ans_filles.csv`, `oms_imc_age_2_5ans_filles.csv` (idem `_garcons`) | Tables OMS IMC pour l'âge, même format | **Cherif** et **Blaise** |
| `calendrier_vitamineA_deparasitage.csv` | Prises de vitamine A (6 à 54 mois) et de déparasitage (12 à 54 mois), avec la dose | **Cherif** |
| `regles_croissance.md` | Rythme des mesures, seuils « à surveiller » / « à orienter », surpoids, stagnation, qui alerter | **Cherif** et **Blaise** (à lire en entier) |
| `sources/` : `calendrier_pev_source.pdf`, `courbes de croissance.pdf`, les `.xlsx` OMS (`table_*`, `IMC_*`) | Documents sources de Gerson (les `.xlsx` ont été convertis en CSV ci-dessus) | personne (référence seulement) |
| `sources/reponses_Gerson_18nov.docx` | Réponses de Gerson du 18 novembre | **Jérôme** |

## Qui prend quoi

| | Cherif (base de données, règles, tableau de bord) | Blaise (application) |
|---|---|---|
| **Calendrier vaccinal** | Le charger dans la base (sa table `vaccine_schedule`) ; calculer les dates de rendez-vous de chaque enfant ; décider quand partent `rappel_j2`, `rappel_veille`, `rappel_jour_j`, `manque_3j` (ligne dans la table `messages`, envoyée sur WhatsApp par le backend de Blaise), puis l'alerte agent à J+7 | Afficher le carnet (fait / à venir / en retard) ; au scan, proposer les doses dues et non faites |
| **Tables OMS (poids, taille, IMC)** | Les charger dans la base (une ligne par indicateur, sexe et mois ; pour le poids, sa table `who_weight_for_age`) ; calculer les 3 z-scores à chaque mesure | Tracer les courbes : lignes −3, −2, médiane, +2, +3 et les points de l'enfant reliés (poids, puis taille et IMC) |
| **Vitamine A et déparasitage** | Calculer les dates de prise de chaque enfant et décider quand part un rappel | Afficher les prises (faites / à venir) dans le carnet |
| **Règles de croissance** | Produire « à surveiller » (z < −2, ou IMC > +2), « à orienter » (z < −3), pour poids, taille et IMC, et la stagnation (au moins 1 mois entre deux mesures, ou chute d'une ligne entière de z) ; décider quand partent `croissance` et `pesee` (même circuit) | Saisir poids et taille (couché avant 2 ans, debout après) ; afficher le résultat ; afficher « mesure à faire » (chaque mois avant 2 ans, tous les 3 mois après) |
| **Où** | `donnees_sante/` | `donnees_sante/` (copié dans l'application par `scripts/sync-voix.mjs`) |

## Règles communes aux deux

- **Une seule source pour les calculs** : les dates, z-scores et alertes de référence sont ceux de la base (Cherif). Si l'application calcule aussi de son côté pour l'affichage, les résultats doivent être **identiques** à ceux de la base.
- **Mêmes règles de croissance partout**, exactement celles de `regles_croissance.md` (1 mois minimum, une ligne entière de z, seuils −2 et −3).
- **Inscription d'un enfant déjà né depuis un moment** : permettre de saisir les vaccins déjà faits (avec leur date, d'après le carnet papier). Sinon l'enfant apparaît « en retard » dès son inscription et déclenche des relances par erreur.
- **Jamais de diagnostic** dans l'application : seulement « normal », « à surveiller » ou « à orienter ».
- **Courbes réservées à l'agent de santé** (7 décembre) : l'éducatrice saisit la pesée du mois, sans voir la courbe ni le statut de croissance.
- **Envoi WhatsApp** : la base (Cherif) décide quel message part et quand ; le backend (Blaise) l'envoie et enregistre la réponse. Détail dans `voix/README_voix.md`, partie « Circuit d'un message ».
- **Uniquement des enfants fictifs.**

## Vitamine A et déparasitage (Gerson, 19 nov.)

| | Vitamine A | Déparasitage |
|---|---|---|
| Première prise | 6 mois | 12 mois |
| Intervalle | 4 à 6 mois (**6 mois retenu** pour les rappels, à confirmer par Gerson) | 6 mois |
| Dernière prise | 59 mois | 59 mois |
| Dose | 100 000 UI de 6 à 11 mois ; 200 000 UI de 12 à 59 mois | Albendazole 200 mg de 12 à 23 mois ; 400 mg de 24 à 59 mois |
| Où | centre de santé, campagne | centre de santé, campagne |

Les dates sont dans `calendrier_vitamineA_deparasitage.csv` (âge en mois révolus, comme les tables OMS).
Audio : les rappels individuels `rappel_vitamine_a` et `rappel_deparasitage` ont été générés
le 4 décembre. `nutrition_suivi` reste à enregistrer (règle R14 coupée en attendant).

## Poids pour la taille (4 déc.)

Tables OMS 2006 officielles, téléchargées sur who.int (page « Weight-for-length/height »,
tableaux « z-scores ») le 4 décembre, originaux dans `sources/` :

| Fichier | Source OMS | Mesure |
|---|---|---|
| `oms_poids_taille_couche_filles.csv` | `sources/wfl_girls_0-to-2-years_zscores.xlsx` | couché (longueur), 45 à 110 cm |
| `oms_poids_taille_couche_garcons.csv` | `sources/wfl_boys_0-to-2-years_zscores.xlsx` | couché (longueur), 45 à 110 cm |
| `oms_poids_taille_debout_filles.csv` | `sources/wfh_girls_2-to-5-years_zscores.xlsx` | debout (taille), 65 à 120 cm |
| `oms_poids_taille_debout_garcons.csv` | `sources/wfh_boys_2-to-5-years_zscores.xlsx` | debout (taille), 65 à 120 cm |

Même format que les autres tables (`Length` ou `Height`, `L`, `M`, `S`, `SD3neg` à `SD3`), une
ligne tous les 0,5 cm. Comme la fiche PCIME « Poids-pour-taille couchée/debout » fournie par
Gerson : table couchée **sous 87 cm**, table debout **à partir de 87 cm** (cassure de la courbe
à 87 cm). Vérifié contre la fiche : à 120 cm, la ligne +3 vaut 31,2 kg (filles) et 30,1 kg
(garçons).

**À valider par Gerson** : les seuils d'action du poids pour la taille. En attendant, le z-score
est calculé et tracé, l'interprétation de l'OMS est affichée (émacié, surpoids...), mais il
n'entre pas dans les alertes.

## Vérifications

- **20 nov.** : vérification des calculs sur 3 enfants de test (Cherif a préparé les 3 enfants et envoyé à Gerson les dates, z-scores et alertes affichés).
- **4 déc.** : les courbes OMS (poids, taille, IMC, poids pour la taille) sont en place ;
  Gerson doit encore valider les seuils d'action du poids pour la taille.

Contact données santé : **Gerson** (via Jérôme).
