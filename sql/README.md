# ɖevi ƒe agbalẽ — données, moteur de règles et tableau de bord (Hack4Children 2026)

## Appliquer le schéma et les données

Tous les scripts SQL du projet sont dans ce dossier (ceux du backend aussi : `05b`, `06b`, `07b`).
Tous sont rejouables.

| Script | Rôle |
|---|---|
| `01_schema.sql` | Tables, calendrier PEV, migrations douces |
| `02_views.sql` | Vues du tableau de bord et droits des vues (pilotage global après `26`) |
| `03_seed_demo.sql` | 300 enfants fictifs (1,6 Mo : trop gros pour le SQL Editor, passer par `npm run db:init`) |
| `04_rules.sql` | Moteur de règles `run_rules`, déclencheurs, fonctions de démo sécurisées, paramètres |
| `05_demo.sql` | Enfant de démonstration (Kossi) |
| `05b_whatsapp.sql`, `06b_demo_envoi.sql`, `07b_app.sql` | Colonnes et fonctions du backend |
| `06_securite_roles.sql`, `07_comptes_structures.sql` | Connexion obligatoire, lecture par rôle, comptes |
| `08_alertes_croissance.sql` | Rattrapage des alertes de croissance (21 nov.) |
| `09_reset_demo.sql` | Remise à zéro de la démo avant une répétition (pas une migration) |
| `10` à `14` | Garderie : présences, dépistages, acte de naissance, cas graves, secours |
| `15` à `23` | Sécurité, journal, alertes, doublons, annonces, districts, spécialiste, tableau de bord, poids pour la taille |
| `24_retrait_mere_relais.sql` | Retire la mère relais si l'ancien script avait été exécuté |
| `25_reference_poids_taille.sql` | Tables OMS du poids pour la taille (comme `npm run db:reference`) |
| `26_pilotage_global.sql` | Un seul rôle `pilotage`, global (anciens comptes `admin` fusionnés) ; rejouer ensuite `20` et `02` |
| `27` à `29` | WhatsApp : fenêtre de 24 h, retours des familles par boutons, relance par appel |
| `30` à `35` | Premier accès et double authentification (`30`, `34`, `35` : code par e-mail), enfant reçu dans un autre centre (`31`), espace famille (`32`), annonces enregistrées au micro (`33`) ; `npm run db:6dec` |
| `36_demandes_suppression.sql` | Demandes de suppression des données envoyées depuis `/suppression-donnees` (`npm run db:8dec`) |
| `37_silence_inscription.sql` | Le jour de l'inscription, la maman ne reçoit que la bienvenue ; les messages des règles (acte, nutrition…) partent le lendemain à leur heure (8 déc.). Rejouer aussi `04_rules.sql` (pesée comptée depuis l'inscription) et `06b_demo_envoi.sql` |
| `38_suivi_premier_passage.sql` | Le suivi de santé commence au premier passage au centre : pour un enfant inscrit par une garderie (sans centre), pas de rappels de vaccin, « vaccin manqué », acte, croissance, vitamine A ni déparasitage ; après son rattachement, pas de « vaccin manqué » pour un vaccin dû avant (9 déc.) |
| `39_mot_de_passe_oublie.sql` | « Mot de passe oublié ? » : table `reinitialisations_mdp` (code à 6 chiffres par e-mail, gardé en empreinte, 15 minutes, 5 essais), lue et écrite par le backend seulement (9 déc.) |
| `controles.sql` | Contrôles après une installation ou une mise en ligne (ne modifie rien) |

**9 décembre :** `37`, `38` et `39` sont dans `db:init` et `db:demo` ; `npm run db:9dec` passe les trois. Dans le SQL Editor : `36`, puis `37`, `38` et `39`, après `04_rules.sql` et `06b_demo_envoi.sql`. Vérifier :

```sql
select to_regclass('public.demandes_suppression');                      -- pas null
select tgname from pg_trigger where tgname = 'silence_inscription';     -- une ligne
select tgname from pg_trigger where tgname = 'suivi_premier_passage';   -- une ligne
select to_regclass('public.reinitialisations_mdp');                     -- pas null
```

### Mise en ligne du 4 décembre (base en ligne : `01` à `14` déjà passés)

**Avant** de déployer le backend et l'application. Dans le SQL Editor de Supabase, un fichier
après l'autre (copier tout le fichier, **Run**, attendre « Success ») :

1. `04_rules.sql`
2. `06b_demo_envoi.sql`
3. `02_views.sql`
4. `15_securite_connexion.sql`, `16_journal_actions.sql`, `17_alertes_risque.sql`, `18_doublons.sql`,
   `19_annonces.sql`, `21_specialiste.sql`, `22_tableau_de_bord.sql`,
   `23_poids_taille.sql`, `24_retrait_mere_relais.sql`
5. `20_districts.sql`, `26_pilotage_global.sql`, puis `02_views.sql` (pilotage global)
6. `25_reference_poids_taille.sql`
7. `controles.sql` : comparer chaque résultat au résultat attendu

Avec Node, la même chose en une commande : `cd scripts && npm run db:4dec`.

Inutile de rejouer `01`, `06_securite_roles.sql` et `10_garderie.sql` sur la base en ligne : leur
ajout du 3 décembre (lecture des alertes) est déjà fait par `17`.

Sans danger pour la version en ligne : le backend et l'application actuels continuent de
fonctionner sur la base migrée. Vérifié sur une copie locale (Postgres 16) : migration depuis
l'état en ligne et installation neuve donnent la même structure (vues, fonctions, droits,
règles d'accès, contraintes).

### Installation d'une base neuve

```powershell
cd scripts
npm install
npm run db:init
```

Ordre appliqué : `01`, `02`, `04`, `03`, `05`, `05b`, `06b`, `07b`, `06`, `07`, `08`, `10` à `24`,
`26` à `29`, `02` à nouveau, `25`, `30` à `39`, puis `scripts/load-reference.mjs` (référentiels de `donnees_sante/` et
recalcul des z-scores). `npm run db:reference` recharge seulement les référentiels.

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
journal ne se modifie pas et ne s'efface pas (déclencheur). Lecture : le pilotage tout,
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
`annonces_validation_par_un_autre`). La validation à deux personnes exige deux comptes
`pilotage` (même rôle global). Si la démo n'a qu'un seul compte :
`update parametres set valeur = 'false' where cle = 'annonces_validation_par_un_autre';`
`09_reset_demo.sql` efface aussi les annonces de la répétition. Rejouable.

### Pilotage global : fusion de `admin` dans `pilotage` (4 déc.)

`20_districts.sql`, puis `26_pilotage_global.sql`, **puis rejouer `02_views.sql`** :

- trois rôles seulement : `agent`, `educatrice`, `pilotage` ;
- les anciens comptes `admin` deviennent `pilotage` ; le pilotage n'est rattaché à aucun district ;
- le pilotage est global : tableau de bord, structures, comptes, annonces et alertes graves de
  toutes les zones, sans filtre de district ;
- les districts restent une étiquette géographique des zones, jamais un filtre d'accès ;
- confidentialité inchangée : le pilotage ne lit pas les dossiers nominatifs des enfants ;
  seule exception, la carte « Alertes graves » (prénom et téléphone des parents pour l'UNICEF).

Rejouable. À exécuter avant le déploiement du backend.

### WhatsApp : fenêtre de 24 h, retours des familles, relance par appel (5 déc.)

`27_fenetre_whatsapp.sql`, `28_retours_familles.sql`, puis `29_relance_appel.sql`, après `26`
(avec Node : `cd scripts && npm run db:whatsapp`) :

- `27` : table `whatsapp_contacts` (dernier message reçu de chaque numéro, dernière invitation).
  Hors de la fenêtre de 24 h, le backend envoie le modèle d'invitation approuvé par Meta ; le
  vocal part quand la famille répond. Table réservée au backend (aucune lecture par l'application) ;
- `28` : boutons « J'ai compris », « J'ai une question », « J'ai besoin d'aide » après les
  vocaux qui demandent quelque chose à la famille (`messages.feedback` ; liste `AVEC_RETOUR` du
  backend depuis le 9 décembre : pas sous la bienvenue ni sous les annonces). Une question ou une demande d'aide crée une ligne
  `family_requests`, lue seulement par l'agent du centre de l'enfant (ni l'éducatrice, ni le
  pilotage). L'action « demande » s'ajoute au journal ;
- `29` : autorisation d'appel de chaque famille et état de l'appel de relance
  (`messages.call_status`, `call_duration_s`).

Rejouables. À exécuter avant le déploiement du backend.

### Premier accès, double authentification, autre centre, espace famille, annonces enregistrées (6 déc.)

`30_premier_acces_double_auth.sql`, `31_acces_hors_centre.sql`, `32_espace_famille.sql`,
`33_annonces_enregistrees.sql`, puis `34_double_auth_tous.sql` et `35_code_email_2fa.sql`,
après `29` (avec Node : `cd scripts && npm run db:6dec`) :

- `30` : mot de passe provisoire à changer à la première connexion (valable 72 heures),
  double authentification exigée pour les trois rôles (`pilotage,agent,educatrice`).
  `mon_role()`, `mon_centre()` et `ma_garderie()` ne renvoient plus rien tant que
  la session n'a pas fait ces deux étapes : aucune lecture possible ;
- `31` : enfant reçu dans un autre centre. L'agent scanne la carte et choisit un motif : il lit
  le carnet pendant 12 heures (`parametres.acces_hors_centre_h`) ; l'ouverture et le transfert
  du suivi sont notés au journal ;
- `32` : liens de l'espace famille. Seule l'empreinte du lien est gardée ; table réservée au
  backend ;
- `33` : annonces enregistrées au micro (table `annonces_audio`, réservée au backend) et
  ciblage par tranche d'âge (`familles_cibles` prend deux paramètres de plus) ;
- `34` : applique la double authentification aux agents et aux éducatrices, et retire
  l'exemption des comptes de démonstration. Chaque compte existant voit le QR code à sa
  prochaine connexion ; les nouveaux comptes le voient après le changement du mot de passe.
- `35` : alternative au QR code par e-mail. Le backend envoie un code à 6 chiffres à l'adresse
  du profil (10 minutes, 5 essais) et la session Supabase vérifiée est reconnue par
  `session_autorisee()` (table `sessions_2fa`). Le code e-mail ne remplace pas le mot de passe.

Rejouables. À exécuter **avant** le déploiement du backend et de l'application.

Dépannage exceptionnel : `update parametres set valeur = 'pilotage' where cle = 'double_auth_roles';`
ou `update profiles set sans_double_auth = true where lower(email) = '...';`.

### Rendez-vous chez le spécialiste après un dépistage « à orienter » (3 déc.)

`21_specialiste.sql`, après `20` et le `04` du 3 décembre : colonnes
`screenings.specialiste_vu_le` et `specialiste_note`. La règle R12 de `run_rules` crée une
alerte `referral` pour l'agent quand, 30 jours après un dépistage « à orienter »
(`parametres.specialiste_delai_jours`), aucun passage chez le spécialiste n'est noté. L'agent
le note dans l'onglet Développement du dossier : l'alerte se ferme. Rejouable.

### Tableau de bord : carte, dépistages, écoute (3 déc.)

`22_tableau_de_bord.sql`, après `21` : positions **approximatives** des 6 quartiers de la démo
(`zones.lat`, `zones.lng`, à corriger au besoin) et trois vues agrégées pour le pilotage global :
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

### Mère relais : retirée (4 déc.)

L'équipe ne garde pas le rôle de mère relais. `24_retrait_mere_relais.sql` retire tout ce que
l'ancien `24_mere_relais.sql` (3 déc.) avait pu créer (vue, fonction, alertes `relais_visite`,
comptes, `profiles.zone_id`) ; sans effet sur une base où il n'a jamais été exécuté. Rejouable.
Si le compte `relais@example.com` a été créé, le supprimer dans Supabase (Authentication > Users).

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

`09_reset_demo.sql` supprime les annonces vocales du pilotage et les anciens vocaux
d'orientation (plus créés depuis le 4 décembre) : les deux seules familles de messages
créées en dehors du seed. Il ne touche ni aux enfants, ni aux rendez-vous, ni aux alertes.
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
- `messages.audio_url` reste **vide** : le backend résout l'audio dans le catalogue (depuis, il y écrit le chemin du `.ogg` envoyé).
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
  - serveur (backend, scripts : connexion directe sans jeton) : tout ;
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

- `apps/frontend/src/lib/pilotage.ts` lit les vues agrégées `v_*` ; l'écran est
  `apps/frontend/src/app/(app)/pilotage/page.tsx` (`/pilotage`).
- Le journal des messages de l'agent (`/messages`) lit la table `messages` sous RLS ; `v_message_log`
  reste réservée au serveur.
- Variables : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- Le rôle pilotage ne lit pas les tables nominatives des enfants (`children`, `guardians`,
  `appointments`, `weigh_ins`, `messages`, `alerts`) ; il lit les vues agrégées, les structures,
  les comptes, les annonces et les alertes graves des garderies.

## Audio

Les audios sont dans `voix/audio/messages/` (232 `.ogg` au 9 décembre), décrits par
`index_messages.json`. La correspondance entre `template_code` et `id` du catalogue
est dans `voix/README_voix.md`. La convention `.mp3` de la première version est
abandonnée : le chemin réel vient du champ `ogg` du catalogue.

## À valider ou compléter

- Vérification des calculs par Gerson sur 3 enfants de test (20 nov.), avec poids
  **et taille** pour couvrir les trois indicateurs.
- Rappels vitamine A et déparasitage : branchés le 4 décembre (`rappel_vitamine_a`, `rappel_deparasitage`).
- Régénérer le seed juste avant les captures et la démo :
  `python seed/generate_seed.py` puis `npm run db:init`.
