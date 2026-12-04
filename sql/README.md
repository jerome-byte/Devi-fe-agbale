# ɖevi ƒe agbalẽ — données, moteur de règles et tableau de bord (Hack4Children 2026)

## Appliquer le schéma et les données

### Méthode recommandée : le script du projet

```powershell
cd scripts
npm install
npm run db:init
```

Cette commande installe une base neuve, dans l'ordre :

1. `01_schema.sql`, `02_views.sql`, `04_rules.sql` : tables, vues, moteur de règles
2. `03_seed_demo.sql` puis `05_demo.sql` : 300 enfants fictifs et l'enfant de démonstration (Kossi)
3. `apps/backend/sql/05` à `07` : tables du backend
4. `06_securite_roles.sql`, `07_comptes_structures.sql`, `08_alertes_croissance.sql`
5. `10_garderie.sql` à `24_mere_relais.sql`
6. `02_views.sql` à nouveau (vues filtrées par district, qui ont besoin de `20`)
7. `scripts/load-reference.mjs` : référentiels de `donnees_sante/` et recalcul des z-scores

`npm run db:reference` recharge seulement les référentiels (calendrier et tables OMS)
sans toucher aux enfants.

### Méthode manuelle (SQL Editor)

Exécuter `01`, `02`, `04` puis `03` dans cet ordre. Le seed fait 1,6 Mo et près de
12 000 lignes : l'éditeur web le refuse, il faut passer par le script ou découper le
fichier.

### Sécurité et comptes (après les scripts du backend `apps/backend/sql/05` à `07`)

1. `06_securite_roles.sql` : connexion obligatoire, chaque rôle ne lit que ses enfants (agent : son centre ; éducatrice : sa garderie ; pilotage : vues agrégées seulement).
2. `07_comptes_structures.sql` : type de structure (hôpital ou centre de santé), e-mail et état des comptes. Un compte désactivé ne lit plus rien, même avec une session ouverte. Les structures et les comptes se créent ensuite depuis les pages Structures et Comptes du pilotage.

Les deux scripts sont rejouables.

### Mise en ligne du 4 décembre (travail de Cherif fusionné dans master)

Sur la base en ligne (scripts `01` à `14` déjà passés), **avant** de déployer le backend et
l'application, en une commande : `cd scripts && npm run db:4dec`. Elle remplace `db:3dec`, et
l'ordre ci-dessous remplace ceux de `docs/audit_securite_3dec.md` et de `README_FINALE.md` :

1. `04_rules.sql` : fonctions sécurisées, paramètres, règles R4b et R12 à R14
2. `apps/backend/sql/06_demo_envoi.sql` : fonctions de démo réservées au serveur
3. `02_views.sql` : droits des vues et vue `zones_visibles` (dont `22` a besoin)
4. `15_securite_connexion.sql` à `24_mere_relais.sql`, dans l'ordre des numéros
5. `02_views.sql` à nouveau : vues filtrées par district (**après** `20`)
6. `scripts/load-reference.mjs` : tables OMS, dont le poids pour la taille (`23`)

Inutile de rejouer `01`, `06_securite_roles.sql` et `10_garderie.sql` sur la base en ligne : leurs
ajouts du 3 décembre sont déjà faits par `24` (alerte `relais_visite`) et `17` (lecture des
alertes). `09_reset_demo.sql` ne sert qu'avant une répétition.

Sans danger pour la version en ligne : le backend et l'application actuels continuent de
fonctionner sur la base migrée. Vérifié sur une copie locale (Postgres 16) : migration depuis
l'état en ligne, installation neuve, rejeu complet ; mêmes fonctions, vues, règles d'accès et
droits dans les deux cas.

Contrôles après la migration (SQL Editor) :

    select rule, n from run_rules();                                    -- répond, sans erreur
    select has_function_privilege('anon', 'run_rules(date,uuid,boolean,integer)', 'execute');  -- false
    select cle, valeur from parametres order by cle;                    -- demo_active = true
    select count(*) from who_weight_for_height;                         -- > 0 après load-reference

### Rattrapage des alertes de croissance (21 nov.)

`08_alertes_croissance.sql` crée les alertes `growth_surveiller` et `growth_orient`
manquantes : `run_rules` n'examine que les pesées de moins de 45 jours et saute les
enfants qui ont déjà une alerte de stagnation, si bien que des enfants « à surveiller »
ou « à orienter » n'avaient aucune alerte. À exécuter une fois dans le SQL Editor,
après `07`. Rejouable.

### Garderie : présences, dépistages et signalements (2 déc.)

`10_garderie.sql` crée trois tables, lisibles selon le rôle (RLS) et écrites seulement
par le backend :

- `attendances` : l'arrivée d'un enfant à la garderie (une ligne par enfant et par jour) ;
- `screenings` : le résultat d'un dépistage aux âges clés ;
- `daycare_incidents` : un problème signalé par l'éducatrice et la chaîne qui suit
  (parents ; secours si la vie de l'enfant est en danger). L'agent de santé n'en voit aucun.

Il cache aussi à l'éducatrice, dans la base et plus seulement à l'écran, les vaccins,
les messages et les alertes qui ne lui sont pas destinées. Il peut être exécuté avant
le déploiement de l'application.

`11_acte_naissance.sql` cache aussi l'acte de naissance à l'éducatrice : la colonne
n'est plus lisible dans `children`, et l'agent la lit par la vue `v_actes_naissance`.
À exécuter **après** le déploiement de la version du 2 décembre (une version plus
ancienne lit la colonne directement et ne chargerait plus les enfants).

`06_securite_roles.sql` contient les mêmes règles : le rejouer ne rouvre rien, mais
seulement avec la version du 2 décembre de l'application.

Le script rattache aussi à leur garderie les enfants inscrits par une éducatrice avant
le 2 décembre (le backend ne remplissait pas `daycare_id`). À exécuter une fois dans le
SQL Editor, après `07` et `08`. Rejouable.

### Questionnaire de dépistage et enfant en danger (2 déc.)

Le signalement « Enfant en danger » a été retiré de l'application le 4 décembre (Gerson : la
maltraitance est laissée de côté) ; la table `child_protection_reports` reste, inutilisée.

`12_garderie_protection.sql`, après `10` :

- `screenings` accepte aussi le résultat « à surveiller » et garde les réponses au
  questionnaire (`answers`) ;
- `child_protection_reports` reçoit les signalements confidentiels d'un enfant en danger.
  Ni la famille, ni l'auteur, ni les autres utilisateurs ne peuvent les lire ; ils sont
  transmis à l'UNICEF par `13_alertes_unicef.sql`.

Sans danger pour la version en ligne : peut être exécuté avant le déploiement. Rejouable.

### Cas graves vers l'UNICEF (2 déc.)

`13_alertes_unicef.sql`, après `12` : l'éducatrice prévient les parents, jamais l'agent de
santé. Les cas graves (urgence vitale signalée par la garderie, enfant en danger) sont
lisibles par le pilotage (UNICEF), avec le prénom de l'enfant, le numéro des parents et la
garderie : seule exception à la règle « le pilotage ne voit aucun nom ». Sans danger pour
la version en ligne. Rejouable.

### Parents d'abord, secours avec leur accord (2 déc.)

`14_accord_secours.sql`, après `13` : lors d'un problème à la garderie, l'éducatrice
appelle toujours les parents en premier. Le script ajoute leur réponse « d'accord pour
appeler les secours », qui déclenche l'appel du 118 ou du 8200 et l'alerte à l'UNICEF.
Sans danger pour la version en ligne : peut être exécuté avant le déploiement. Rejouable.

### Sécurité : connexion et vues (3 déc.)

`15_securite_connexion.sql`, après `14` : table `connexions_essais` (blocage de la connexion
après 5 échecs par e-mail en 15 minutes, ou 20 par adresse IP), et vues agrégées du pilotage
fermées à la clé publique. Rapport complet : `docs/audit_securite_3dec.md`. Sans danger pour la
version en ligne. Rejouable.

### Journal des actions (3 déc.)

`16_journal_actions.sql`, après `15` : table `journal_actions`, qui note qui a inscrit,
vacciné, pesé, dépisté ou consulté quel dossier, et quand (écrite par le backend ; chaque
ouverture d'un dossier dans l'application est notée, une fois toutes les 10 minutes). Le
journal ne se modifie pas et ne s'efface pas (déclencheur). Lecture : l'administrateur tout,
l'agent l'historique des dossiers de son centre (onglet « Historique » du dossier), sauf les
signalements d'enfant en danger. Les vaccins et les pesées gardent aussi leur auteur
(`recorded_by`). Sans danger pour la version en ligne : le backend continue sans journal tant
que la table manque. Rejouable.

### Alertes lues dans la base, liste classée par risque (3 déc.)

`17_alertes_risque.sql`, après `16` :

- chaque rôle ne lit que ses alertes : l'agent les alertes « agent » de son centre,
  l'éducatrice les alertes « éducatrice » de sa garderie (même règle dans `06` et `10`) ;
- une alerte se ferme seule quand sa cause disparaît (vaccin du même contact fait, acte de
  naissance obtenu, nouvelle mesure normale) ; le backend lance `run_rules` pour l'enfant après
  chaque pesée, pour que les alertes de croissance arrivent tout de suite ;
- `v_risque_enfants` : score de risque (`v_child_risk`) des enfants du centre de l'agent ; sa
  liste est classée par ce score. Le pilotage ne lit toujours que `v_risk_by_zone`.

L'application ne recalcule plus les alertes (`lib/regles.ts`) : elle lit la table `alerts` et
n'ajoute que des rappels d'agenda (vaccin du jour, retard de moins de 7 jours, mesure ou
dépistage à faire). Le moteur doit tourner régulièrement : pg_cron, ou `REGLES_INTERVALLE_S=3600`
sur Render. Sans danger pour la version en ligne. Rejouable.

### Anti-doublon entre garderie et centre de santé (3 déc.)

`18_doublons.sql`, après `17` : le même enfant est reconnu à son prénom (`prenom_cle` :
« Kossi » = « Kosi » = « Kɔsi »), sa date de naissance et le téléphone de sa mère
(`telephone_cle` : les 8 derniers chiffres).

- Les trois concordent : le backend complète le dossier existant au lieu d'en créer un second.
- Deux sur trois : doute (`doublons_possibles`). L'agent tranche, à l'inscription ou dans la
  carte « Doublons à vérifier » de son accueil ; l'éducatrice ne voit jamais cet écran.
- « Même enfant » : `fusionner_enfants` réunit les deux dossiers dans le plus ancien (vaccins,
  mesures, présences, dépistages, messages) ; si les numéros diffèrent, les deux sont gardés.
  L'ancienne carte QR et l'historique mènent au dossier gardé (`enfants_fusionnes`).

Sans danger pour la version en ligne. Rejouable.

### Confidentialité des annonces (3 déc.)

`19_annonces.sql`, après `18` (et après le `04` du 3 décembre, qui crée `parametres`), **avant**
le déploiement du backend : table `annonces` (journal : qui a enregistré, qui a validé, quand,
combien de familles), `messages.annonce_id`, `guardians.annonces_refusees_at`, fonction
`familles_cibles` (calcul du serveur : une famille par numéro, sans les désabonnés).

- Au moins 20 familles par envoi, deux annonces envoyées par semaine au plus.
- Seuls les messages « Annonce » du catalogue, sans prénom ni centre, partent en masse.
- Une personne enregistre l'annonce, une autre la valide (c'est l'envoi).
- La famille qui répond « 0 » ne reçoit plus d'annonces (ses rappels de vaccins continuent).

Seuils dans `parametres` (`annonces_familles_min`, `annonces_par_semaine`,
`annonces_validation_par_un_autre`). Démo avec un seul compte de pilotage :
`update parametres set valeur = 'false' where cle = 'annonces_validation_par_un_autre';`
`09_reset_demo.sql` efface aussi les annonces de la répétition. Rejouable.

### Plusieurs districts et plusieurs administrateurs (3 déc.)

`20_districts.sql`, après `19`, **puis rejouer `02_views.sql`** :

- table `districts` (le Golfe pour les zones existantes) ; chaque zone a son district ;
- un compte de pilotage est rattaché à un district (`profiles.district_id`, le Golfe pour les
  comptes existants) : vues du tableau de bord (`zones_visibles`), structures, comptes,
  annonces et alertes graves limitées à son district ;
- l'administrateur (rôle `admin`, national) voit tout, crée les districts et les comptes de
  pilotage et d'administration (pages Structures et Comptes) ; il peut y en avoir plusieurs.

Rejouable. À exécuter avant le déploiement du backend du 3 décembre.

### Rendez-vous chez le spécialiste après un dépistage « à orienter » (3 déc.)

`21_specialiste.sql`, après `20` et le `04` du 3 décembre : colonnes
`screenings.specialiste_vu_le` et `specialiste_note`. La règle R12 de `run_rules` crée une
alerte `referral` pour l'agent quand, 30 jours après un dépistage « à orienter »
(`parametres.specialiste_delai_jours`), aucun passage chez le spécialiste n'est noté. L'agent
le note dans l'onglet Développement du dossier : l'alerte se ferme. Rejouable.

### Tableau de bord : carte, dépistages, écoute (3 déc.)

`22_tableau_de_bord.sql`, après `21` : positions **approximatives** des 6 quartiers de la démo
(`zones.lat`, `zones.lng`, à corriger au besoin) et trois vues agrégées, filtrées par district :
`v_zones_carte` (carte schématique du pilotage, sans fond de carte chargé d'Internet),
`v_screening_by_zone` (enfants en âge d'être dépistés, dépistés, résultats, orientés vus par le
spécialiste) et `v_listen_by_template` (taux d'écoute par type de message). Le bouton
« Exporter » du tableau de bord télécharge ces chiffres en CSV (aucun nom). Rejouable.

### Poids pour la taille (3 déc.)

`23_poids_taille.sql`, après `22` : table `who_weight_for_height` et z-score `weigh_ins.wfh_z`
calculé à chaque mesure, avec la table couchée sous 87 cm et la table debout à partir de 87 cm
(fiche PCIME). Tables OMS officielles dans `donnees_sante/` (4 déc.) : les charger avec
`cd scripts && npm run db:reference`. Le z-score n'entre pas encore dans le statut ni dans les
alertes (seuils à valider par Gerson). Rejouable.

### Mère relais (3 déc.)

`24_mere_relais.sql`, après `23` et le `04` du 3 décembre : rôle `relais`, rattaché à une zone
(`profiles.zone_id`). La règle R4b de `run_rules` crée une alerte `relais_visite` quand un enfant
du quartier a manqué un vaccin depuis 7 jours (en même temps que l'alerte de l'agent). La mère
relais ne lit que `v_relais_visites` (prénom et âge, mère et téléphone, vaccin manqué) : aucun
dossier. Le vaccin fait ferme aussi son alerte. Compte de démonstration : créer
`relais@example.com` dans Supabase Auth, puis rejouer le script (quartier de Bè-Kpota). Rejouable.

### Conseil nutrition de la semaine (3 et 4 déc.)

Règle R13 de `run_rules` (`04_rules.sql`) : un conseil nutrition par enfant tous les 7 jours
selon son âge (`NUTRITION_0_5`, `_6_8`, `_9_11`, `_12_23`, `_24_59`). Les 5 vocaux existent
depuis le 4 décembre ; la règle est **coupée par défaut** :

    update parametres set valeur = 'true' where cle = 'conseil_nutrition_actif';

Règle R14 : trois jours après, « Avez-vous pu le faire ? » (`NUTRITION_SUIVI`, boutons 1 oui /
2 non, réponse notée sur le message, sans alerte). Interrupteur à part, **coupé** tant que le
vocal `nutrition_suivi` n'est pas enregistré (sinon chaque envoi échouerait) :

    update parametres set valeur = 'true' where cle = 'suivi_nutrition_actif';

Ces conseils ne comptent pas dans le score de risque. L'activité d'éveil (ancienne règle R15)
a été supprimée le 4 décembre, comme décidé le 2 décembre.

### Remise à zéro de la démo (avant une répétition)

`09_reset_demo.sql` supprime les annonces vocales du pilotage et les vocaux
d'orientation de la garderie : les deux seules familles de messages créées en
dehors du seed. Il ne touche ni aux enfants, ni aux rendez-vous, ni aux alertes.
Rejouer ensuite `05_demo.sql` (`npm run db:sql -- ../sql/05_demo.sql`) pour
recaler Kossi sur la date du jour : il le replace à 96 jours avec un
rendez-vous à J+2 et efface ses messages.

## Référentiels validés par Gerson

| Fichier | Table | Vue de compatibilité |
|---|---|---|
| `donnees_sante/calendrier_pev.csv` | `vaccine_schedule` | `calendrier_vaccinal` |
| `donnees_sante/oms_poids_age_filles.csv` | `who_weight_for_age` | `oms_reference` |
| `donnees_sante/oms_poids_age_garcons.csv` | `who_weight_for_age` | `oms_reference` |
| `donnees_sante/oms_taille_age_*.csv` (4) | `who_height_for_age` | `oms_reference` |
| `donnees_sante/oms_imc_age_*.csv` (4) | `who_bmi_for_age` | `oms_reference` |
| `donnees_sante/calendrier_vitamineA_deparasitage.csv` | `vitamin_a_schedule` | table directe |

- 23 doses, 9 contacts, de la naissance à 15 mois.
- Codes officiels : `BCG`, `VPO`, `PENTA`, `PNEUMO`, `ROTA`, `VPI`, `VAP`, `RR`, `VAA`, `MENA`.
- Tables OMS : poids (61 mois), taille et IMC (0-24 et 24-60 mois), par sexe,
  avec `L`, `M`, `S` et les écarts-types `SD3neg` à `SD3`. La vue `oms_reference`
  réunit les trois indicateurs et indique la bande (`0-2`, `2-5`, `0-5`).
- Vitamine A (9 contacts) et déparasitage (8 contacts) : `vitamin_a_schedule`.
- Les vues `calendrier_vaccinal` et `oms_reference` exposent les noms et colonnes
  attendus par les notices de `donnees_sante/` (lecture seule).

## Corrections de l'issue (19 nov.)

- Centre **Sylvanus Olympio** ajouté (`health_centers`, id 7).
- Seed limité aux **10 prénoms du catalogue audio** (Kosi, Ama, Yao, Afi, Kodzo,
  Akosiwa, Komi, Sena, Abla, Mawuli).
- Tous les messages partent en **WhatsApp** (`MISSED_3` inclus).
- **RLS activée** sur toutes les tables (politiques par rôle à écrire avec Blaise).
- `messages.audio_url` reste **vide** : le backend résout l'audio dans le catalogue.
- Une **stagnation** met le statut à `a_surveiller` (et non `normal`).
- `run_rules` produit aussi **pesée**, **croissance**, **vitamine A** et
  **déparasitage**.
- 3 enfants de test et rapport : `npm run gerson:check` →
  `docs/verification_gerson_20nov.md`.
- Réponse **« 2 »** de la mère à la relance : alerte `reply_unavailable` pour l'agent
  de son centre (déclencheur `messages_reponse_empechement`, `04_rules.sql`).

## Moteur de règles

- Production : `select * from run_rules();` (pg_cron toutes les heures, ou appel serveur). Idempotent.
- Un enfant inscrit (hors démo) reçoit son calendrier vaccinal automatiquement (déclencheur).
- Une pesée insérée reçoit son z-score poids (LMS) ; si la taille est saisie, le
  z-score taille et l'IMC (poids / taille²) avec son z-score. Les seuils −2 / −3
  s'appliquent aux trois indicateurs, l'IMC > +2 vaut « à surveiller ». Le statut
  retenu est le plus grave, avec `status_indicator` (`poids`, `taille`, `imc`).
  La tendance suit la règle de Gerson (un mois minimum, poids identique ou en
  baisse, ou une ligne de z).
- Boutons de démo (à appeler via `supabase.rpc`) :
  `demo_fast_forward(child_id, 'J-2' | 'J-1' | 'J0' | 'MISSED_3' | 'MISSED_7')`
  `demo_reset_child(child_id)` remet l'enfant à zéro entre deux répétitions.
- Actions d'alerte : `ack_alert(alert_id)` (open → acknowledged),
  `resolve_alert(alert_id)` (→ resolved, avec `resolved_at`).
- **Sécurité (3 déc.)** : ces fonctions sont `security definer` (elles passent outre la
  RLS), donc chacune vérifie qui l'appelle (`peut_agir_sur_enfant`, `peut_traiter_alerte`) :
  - serveur (backend, scripts : connexion directe sans jeton) et administrateur : tout ;
  - agent : les enfants et les alertes « agent » de son centre ; `run_rules` pour tout le
    district reste réservé au serveur ;
  - éducatrice : seulement les alertes « éducatrice » de sa garderie ;
  - pilotage et visiteurs non connectés : rien (`anon` n'a plus le droit d'exécuter).
- Rejouer `04_rules.sql` après `06_securite_roles.sql` ne rouvre plus rien : le script
  retire lui-même le droit d'exécuter à `anon` et à `public`.
- **Couper la démo en production** (avance rapide, remise à zéro, dates simulées) :
  `update parametres set valeur = 'false' where cle = 'demo_active';`
  La table `parametres` n'est lisible que dans le SQL Editor.

## Tableau de bord

- `lib/dashboard.ts` lit les vues `v_*` ; `app/dashboard/page.tsx` compose l'écran.
- `v_message_log` alimente l'écran `/journal` (vue de démonstration, prénoms fictifs).
- Variables : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- Le rôle pilotage ne lit que les vues agrégées (voir les `grant` en bas de `02_views.sql`).

## Audio

Les audios sont dans `voix/audio/messages/` (99 `.ogg`), décrits par
`index_messages.json`. La correspondance entre `template_code` et `id` du catalogue
est dans `voix/README_voix.md`. La convention `.mp3` de la première version est
abandonnée : le chemin réel vient du champ `ogg` du catalogue.

## À valider ou compléter

- Vérification des calculs par Gerson sur 3 enfants de test (20 nov.), avec poids
  **et taille** pour couvrir les trois indicateurs.
- Rappels vitamine A et déparasitage : calendrier chargé, messages à brancher.
- Régénérer le seed juste avant les captures et la démo :
  `python seed/generate_seed.py` puis `npm run db:init`.
