# Règles de croissance — ɖevi ƒe agbalẽ

Validées par **Gerson Akagbe** (référent médical) le 18 novembre 2026, complétées le 19 novembre.
Référence : normes de croissance de l'OMS (2006) ; support de Gerson `sources/courbes de croissance.pdf`.

## Indicateurs suivis

| Indicateur | Mesures nécessaires | Tables OMS (z-scores) |
|---|---|---|
| **Poids pour l'âge** | poids | `oms_poids_age_filles.csv`, `oms_poids_age_garcons.csv` (0-5 ans) — **disponibles** |
| **Taille pour l'âge** | taille (couché avant 2 ans, debout après) | `oms_taille_age_0_2ans_filles.csv`, `oms_taille_age_2_5ans_filles.csv` (idem `_garcons`) — **disponibles** |
| **IMC pour l'âge** | poids et taille (IMC = poids en kg / taille en m²) | `oms_imc_age_0_2ans_filles.csv`, `oms_imc_age_2_5ans_filles.csv` (idem `_garcons`) — **disponibles** |

Calcul du z-score (méthode OMS, colonnes `L`, `M`, `S` de la ligne correspondant à l'âge en mois) :
**z = ((mesure / M)^L − 1) / (L × S)**

## Rythme des mesures (poids et taille)

- **De 0 à 2 ans : une fois par mois.**
- **De 2 à 5 ans : une fois tous les trois mois.**

La pesée/mesure suivante est due à cette échéance : c'est elle qui déclenche le message `pesee`.

## Seuils d'alerte

| Résultat | Règle | Qui est alerté |
|---|---|---|
| **À surveiller** | z-score < −2 | Message `croissance` à la famille + alerte à l'agent de santé |
| **À orienter** | z-score < −3 | Alerte prioritaire à l'agent de santé |
| **Stagnation** | Poids identique ou en baisse entre deux mesures espacées d'au moins un mois, **ou** chute d'au moins une ligne de z-score | Message `croissance` à la famille + alerte à l'agent de santé |

- Écart minimum entre deux mesures pour juger une stagnation : **1 mois**.
- L'application n'affiche **jamais de diagnostic** : seulement « à surveiller » ou « à orienter ».

## Confirmé par Gerson le 19 novembre

1. Les seuils −2 (« à surveiller ») et −3 (« à orienter ») s'appliquent aux **trois indicateurs** : poids pour l'âge, taille pour l'âge et IMC pour l'âge.
2. Pour l'**IMC pour l'âge**, alerter aussi au-dessus de **+2** (surpoids) : résultat « à surveiller », alerte à l'agent de santé.

Taille et IMC : table **0-2 ans** avant 24 mois (taille mesurée couché), table **2-5 ans** à partir de 24 mois (debout).
Le résultat affiché pour l'enfant est le **plus grave** des trois indicateurs.

## Courbes et lecture dans l'application (4 déc., fiches PCIME fournies par Gerson)

Les courbes du dossier reprennent les fiches PCIME du Togo (« Normes OMS de croissance de
l'enfant », de la naissance à 5 ans, valeurs du z ; `sources/courbes de croissance.pdf`) :

- quatre courbes : **poids pour l'âge**, **taille couchée/debout pour l'âge**, **poids pour
  taille couchée/debout**, **IMC pour l'âge** ;
- cadre **rose** pour les filles, **bleu** pour les garçons ; grille fine (mois et années pour
  l'âge, centimètres pour la taille) ;
- **sept lignes de z**, étiquetées à droite : 0 (médiane) en vert, ±1 en orange, ±2 en rouge,
  ±3 en noir ;
- **cassure à 2 ans** pour la taille et l'IMC (couché, puis debout) ; **cassure à 87 cm** pour
  le poids pour la taille (couché sous 87 cm, debout à partir de 87 cm) ;
- les mesures de l'enfant sont marquées et **reliées au point précédent**.

Lecture (formation PCIME, tableau « Interprétation des indicateurs de croissance » de l'OMS) :

| z-score | Taille pour l'âge | Poids pour l'âge | Poids pour la taille | IMC pour l'âge |
|---|---|---|---|---|
| Au-dessus de 3 | Très grand (rarement un problème) | Problème de croissance possible* | Obèse | Obèse |
| Au-dessus de 2 | Normal | Problème de croissance possible* | Surpoids | Surpoids |
| Au-dessus de 1 | Normal | Problème de croissance possible* | Risque possible de surpoids | Risque possible de surpoids |
| Entre 1 et -2 | Normal | Normal | Normal | Normal |
| En dessous de -2 | Retard de croissance | Insuffisance pondérale | Émacié | Émacié |
| En dessous de -3 | Retard de croissance sévère | Insuffisance pondérale sévère | Sévèrement émacié | Sévèrement émacié |

\* À évaluer avec le poids pour la taille ou l'IMC pour l'âge. Un point exactement sur une
ligne est classé dans la catégorie la moins grave. L'allure de la courbe se lit aussi : une
courbe qui croise une ligne de z (vers la médiane : bon signe ; en s'en éloignant : risque),
une chute ou une montée brutale, une courbe plate.

Dans l'application : l'agent de santé voit les courbes et l'interprétation de l'OMS.
L'éducatrice saisit la pesée du mois à la garderie, mais ne voit ni la courbe ni le statut
de croissance (décision du 7 décembre : la croissance est suivie par l'agent de santé). Les seuils d'action restent ceux
ci-dessus (−2, −3, IMC > +2). Le z-score suit la méthode de l'OMS (au-delà de ±3, pour les
indicateurs de poids, l'écart entre les lignes 2 et 3 est prolongé) ; les lignes sont tracées
à partir de L, M et S.

**À relire par Gerson** : les libellés de lecture affichés (`apps/frontend/src/lib/lecture-oms.ts`).
