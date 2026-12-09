# Intégration dans la plateforme — guide développeur

Ce document explique comment brancher la plateforme (pages déjà prêtes) sur la
base Supabase, le moteur de règles et les audios du projet **ɖevi ƒe agbalẽ**
(Hack4Children 2026, UNICEF Togo). Il décrit ce qui existe, ce qu'il faut appeler,
et dans quel ordre.

> **État au 9 décembre 2026.** Depuis le 2 décembre, l'application lit les tables
> directement (sous RLS, avec la session de l'utilisateur) et **écrit uniquement par le
> backend FastAPI** (`apps/backend`), via sa route serveur `/api/backend`. Les exemples
> d'écriture directe dans Supabase plus bas (sections 8.1 et 8.4) décrivent ce que fait le
> backend ; la plateforme, elle, appelle les routes du backend (liste dans
> `apps/backend/README.md`, section « Routes »).

À lire avec :

- `apps/frontend/README.md` : l'application (agent, éducatrice, pilotage).
- `scripts/README.md` : les scripts de la base (schéma, seed, référentiels).
- `sql/README.md` : l'ordre d'application du SQL et les référentiels.
- `voix/README_voix.md` : le catalogue audio et le circuit WhatsApp.
- `donnees_sante/README.md` et `donnees_sante/regles_croissance.md` : les règles médicales et les calculs.

---

## 1. Architecture

```
┌──────────────────────────────────────────────────────┐
│ Application apps/frontend : agent, éducatrice et     │
│ pilotage (tableau de bord, journal, alertes)          │
└─────────┬────────────────────────────────────────────┘
          │  supabase-js (session de l'utilisateur, RLS)
          ▼
┌──────────────────────────────────────────────────────┐
│ Supabase : Postgres + vues + fonctions RPC           │
│  tables (RLS) · vues agrégées · run_rules · alertes  │
└─────────┬────────────────────────────────────────────┘
          │ connexion Postgres DATABASE_URL (serveur uniquement)
          ▼
┌──────────────────────────────────────────────────────┐
│ Backend FastAPI (apps/backend, Render)               │
│  écritures de l'application, envoi WhatsApp, webhook │
└──────────────────────────────────────────────────────┘
```

Règles de base :

- **Le navigateur lit, le backend écrit.** Le navigateur lit les tables et les vues
  que la RLS lui ouvre (centre de l'agent, garderie de l'éducatrice, vues agrégées pour
  le pilotage). Toutes les écritures passent par le backend, appelé par la route serveur
  `/api/backend` de l'application (jeton `BACKEND_TOKEN`, rôle vérifié, utilisateur
  transmis dans `x-devi-utilisateur`).
- La clé **publishable** peut être exposée. La clé **service role** et le mot de
  passe Postgres restent côté serveur.
- Les données sont **fictives** pour le prototype.

---

## 2. Environnement

| Variable | Où | Usage |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API | client et serveur |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → API Keys → publishable | client |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → API Keys → secret | serveur uniquement |
| `SUPABASE_DB_PASSWORD` | Project Settings → Database | scripts SQL |
| `SUPABASE_POOLER_HOST` | Supabase → Connect → Session pooler | scripts SQL |
| `BACKEND_URL`, `BACKEND_TOKEN` | Render (adresse du backend, `ADMIN_TOKEN`) | serveur Next uniquement |
| `DATABASE_URL` | Supabase → Connect → Session pooler | backend |

Projet actuel : `https://wcbzjukgelmztvluxrsn.supabase.co`, pooler
`aws-1-eu-central-2.pooler.supabase.com`.

La connexion directe `db.<ref>.supabase.co` est en IPv6 seul : utiliser le pooler
pour tout script SQL.

---

## 3. Modèle de données

Toutes les tables sont dans le schéma `public`.

### Référentiels

| Table | Colonnes utiles |
|---|---|
| `vaccine_schedule` | `id`, `vaccine_code`, `dose`, `label_fr`, `age_days`, `contact_no`, `contact_label`, `short_name`, `dose_label`, `diseases`, `source`, `status` |
| `who_weight_for_age` | `sex` (`F`/`M`), `age_months` (0-60), `l`, `m`, `s`, `sd3neg`…`sd3` |
| `who_height_for_age` | idem + `band` (`0-2` ou `2-5`) |
| `who_bmi_for_age` | idem + `band` |
| `vitamin_a_schedule` | `produit` (`vitamine_a`/`deparasitage`), `age_mois`, `dose`, `lieu` |
| `zones`, `health_centers`, `daycares` | découpage géographique |

### Acteurs et suivi

| Table | Colonnes utiles |
|---|---|
| `profiles` | `id` (= `auth.users.id`), `full_name`, `role` (`agent`, `educatrice`, `pilotage`), `center_id`, `daycare_id` |
| `children` | `id`, `qr_token`, `first_name`, `birth_date`, `sex`, `center_id`, `daycare_id`, `zone_id`, `has_birth_certificate`, `birth_cert_resolved_at`, `distance_km`, `is_demo`, `created_by` |
| `guardians` | `id`, `child_id`, `name`, `phone`, `language` (`ewe`, `mina`, `kabiye`, `fr`), `channel_pref` (`whatsapp`/`voice`), `is_primary` |
| `appointments` | `id`, `child_id`, `schedule_id`, `due_date`, `status` (`planned`/`done`/`missed`), `done_at` |
| `weigh_ins` | `id`, `child_id`, `measured_at`, `weight_kg`, `height_cm`, `age_months`, `z_score`, `height_z`, `bmi`, `bmi_z`, `trend`, `status`, `status_indicator` |
| `messages` | `id`, `child_id`, `guardian_id`, `appointment_id`, `template_code`, `channel`, `language`, `scheduled_for`, `sent_at`, `status`, `audio_url`, `response_key`, `responded_at`, `is_simulated` ; envoi WhatsApp : `wa_message_id`, `buttons_wa_id`, `attempts`, `error`, `invited_at` ; retours : `feedback`, `feedback_at` ; appels : `call_status`… ; annonces : `annonce_id` |
| `alerts` | `id`, `child_id`, `appointment_id`, `type`, `target_role`, `center_id`, `status`, `created_at`, `resolved_at` |
| Autres tables | `attendances` (présences), `screenings` (dépistages), `daycare_incidents` (problèmes signalés par la garderie), `journal_actions`, `doublons_possibles`, `annonces`, `annonces_audio`, `family_requests` (retours des mères), `whatsapp_contacts` (fenêtre de 24 h, autorisation d'appel), `acces_hors_centre`, `liens_famille`, `sessions_2fa`, `connexions_essais`, `demandes_suppression`, `parametres` |

### Contraintes à connaître

- `children.qr_token` est unique et généré automatiquement (`encode(gen_random_bytes(9),'hex')`).
- Un enfant ne peut avoir qu'un rendez-vous par vaccin/dose : `unique (child_id, schedule_id)`.
- Un message est unique par rendez-vous, modèle et canal.
- Une seule alerte ouverte par enfant, type et rendez-vous.
- `is_demo` distingue les 300 enfants fictifs.

### RLS et droits

- Le SQL active RLS sur **toutes les tables** (`alter table … enable row level
  security` dans `01_schema.sql`) ; les politiques de `06_securite_roles.sql`,
  `10_garderie.sql` et `17_alertes_risque.sql` donnent ensuite la lecture par rôle.
  La clé publishable seule (`anon`) ne lit aucune table brute.
- Les **vues agrégées** du pilotage sont accordées aux comptes connectés ; les **référentiels**
  (calendrier, tables OMS) restent lisibles avec la clé publique ; les **vues nominatives**
  (`v_child_risk`, `v_message_log`, `v_alerts_list`…) sont réservées au serveur
  (`sql/02_views.sql`, `sql/15_securite_connexion.sql`).
- Les fonctions du moteur sont `security definer` : depuis le 3 décembre, `anon` ne
  peut plus les exécuter, et chacune vérifie le rôle et le centre de l'utilisateur
  connecté (voir section 10).
- **Conséquence pour la plateforme** : une écriture directe dans `children`,
  `weigh_ins`, `appointments` ou `alerts` avec la clé publishable sera refusée.
  Deux options :
  1. **Recommandé** : authentification Supabase + politiques RLS par rôle
     (`profiles.role`), puis écritures avec la session de l'agent.
  2. **Rapide** : écritures côté serveur (route handler ou server action) avec la
     clé service role, après vérification du rôle.

---

## 4. Vues disponibles

### Pour le pilotage

| Vue | Contenu |
|---|---|
| `v_kpis` | 8 indicateurs en une ligne |
| `v_zone_summary` | couverture et niveau par zone |
| `v_penta_dropout` | abandon Penta 1→3 |
| `v_birth_cert` | actes de naissance manquants |
| `v_message_engagement` | messages envoyés / écoutés |
| `v_growth_by_zone` | stagnation, insuffisance pondérale, `a_surveiller`, `a_orienter` |
| `v_coverage_trend` | couverture mensuelle sur 12 mois |
| `v_alerts_summary` | alertes par zone et type |
| `v_demo_banner` | nombre d'enfants fictifs |

### Pour les écrans de la plateforme

| Vue | Contenu |
|---|---|
| `calendrier_vaccinal` | `contact`, `age_libelle`, `age_valeur`, `age_unite`, `vaccin_code`, `vaccin_nom`, `dose`, `maladies`, `source`, `statut` |
| `oms_reference` | `indicateur` (`poids_age`, `taille_age`, `imc_age`), `sexe`, `mois`, `l`, `m`, `s`, `sd3neg`…`sd3`, `bande` |
| `v_message_log` | journal : `id`, `child_id`, `first_name`, `center_id`, `center_name`, `zone`, `template_code`, `channel`, `status`, `language`, `scheduled_for`, `sent_at`, `response_key`, `is_simulated` |
| `v_alerts_list` | alertes individuelles : `id`, `child_id`, `first_name`, `zone_id`, `zone`, `center_id`, `center_name`, `type`, `status`, `target_role`, `created_at`, `resolved_at` |
| `v_demo_child` | enfant de démo : `id`, `first_name`, `birth_date`, `center_id`, `center_name`, `zone` |
| `v_health_centers` | liste des centres : `id`, `name`, `zone_id`, `zone` (inscription) |
| `v_zones` | liste des zones : `id`, `name`, `commune`, `prefecture` |
| `v_daycares` | liste des garderies : `id`, `name`, `zone_id`, `center_id` |

Exemple :

```ts
const { data } = await supabase
  .from("calendrier_vaccinal")
  .select("*")
  .order("contact");
```

---

## 5. Fonctions RPC

Toutes s'appellent avec `supabase.rpc(...)`. Dans l'application actuelle, seul le backend
les appelle (fonctions de démonstration, `run_rules` après une inscription ou une pesée) ;
les alertes se traitent par `POST /app/alertes/{id}`.

### `run_rules`

```ts
const { data, error } = await supabase.rpc("run_rules");
// data: [{ rule: "rappel J-2", n: 1 }, ...]
```

Signature SQL :
`run_rules(p_as_of date default current_date, p_child_id uuid default null, p_simulated boolean default false, p_lookback_days int default 60)`
→ `table(rule text, n int)`.

- Idempotent : peut tourner à chaque heure.
- Crée les messages `J-2`, `J-1`, `J0`, `MISSED_3`, `BIRTH_CERT`, `PESEE`, `CROISSANCE`,
  `VITAMINE_A`, `DEPARASITAGE`, `NUTRITION_*` (si activé), et les alertes `missed_7d`,
  `birth_cert_missing`, `growth_stagnation`, `growth_surveiller`, `growth_orient`, `referral`.
- Enfant inscrit par une garderie (sans centre) : pas de rappels de vaccin, d'acte,
  de croissance, de vitamine A ni de déparasitage avant son rattachement à un centre
  (`sql/38_suivi_premier_passage.sql`).
- Le jour de l'inscription d'un enfant, `sql/37_silence_inscription.sql` décale ses
  messages au lendemain (sauf la bienvenue) et n'écrit pas les rappels J-2, J-1, J0.
- En production : appel serveur (cron) plutôt que navigateur.

### `demo_fast_forward`

```ts
const { data } = await supabase.rpc("demo_fast_forward", {
  p_child_id: childId,
  p_event: "J-2", // "J-2" | "J-1" | "J0" | "MISSED_3" | "MISSED_7"
});
```

Simule la date par rapport au prochain rendez-vous de l'enfant et exécute le
moteur pour lui. Retourne `table(simulated_date date, rule text, n int)`.

### `demo_reset_child`

```ts
await supabase.rpc("demo_reset_child", { p_child_id: childId });
```

Supprime les messages et alertes de l'enfant, remet les rendez-vous manqués à
`planned`. Les rendez-vous `done` sont conservés.

### `ack_alert` / `resolve_alert`

```ts
await supabase.rpc("ack_alert", { p_id: alertId });
await supabase.rpc("resolve_alert", { p_id: alertId });
```

`ack_alert` : `open` → `acknowledged`. `resolve_alert` : `open`/`acknowledged` →
`resolved` avec `resolved_at = now()`.

### Enfant de démonstration

```ts
const { data: child } = await supabase
  .from("v_demo_child")
  .select("*")
  .maybeSingle();
```

---

## 6. Codes et conventions

### Vaccins

`BCG`, `VPO`, `PENTA`, `PNEUMO`, `ROTA`, `VPI`, `VAP`, `RR`, `VAA`, `MENA`.
23 doses, 9 contacts, de la naissance à 15 mois. `dose` vaut `0` pour VPO 0, `1`
pour BCG / VAA / MENA (affiché « unique » dans le calendrier).

### Messages

| `template_code` | `id` du catalogue audio | Variables |
|---|---|---|
| `WELCOME` | `bienvenue` | aucune |
| `J-2` | `rappel_j2` | aucune |
| `J-1` | `rappel_veille` | prénom + centre |
| `J0` | `rappel_jour_j` | prénom + centre |
| `MISSED_3` | `manque_3j` | aucune (+ boutons 1 / 2) |
| (réponse 1 / 2) | `reponse_vient` / `reponse_empechement` | aucune |
| `BIRTH_CERT` | `acte_naissance` | prénom |
| `PESEE` | `pesee` | prénom |
| `CROISSANCE` | `croissance` | prénom |
| `NUTRITION_0_5` … `NUTRITION_24_59` | `nutrition_0_5` … `nutrition_24_59` | aucune |
| `NUTRITION_SUIVI` | `nutrition_suivi` (audio à enregistrer) | aucune (+ boutons 1 / 2) |
| `VITAMINE_A` | `rappel_vitamine_a` | prénom |
| `DEPARASITAGE` | `rappel_deparasitage` | prénom |

Statuts d'un message : `scheduled` → `sent` → `delivered` → `listened`, ou
`failed`. Canaux : `whatsapp` (prototype) et `voice` (finale). `response_key` :
1 = viendra, 2 = empêchement, 3 = autre.

Boutons : « 1 » / « 2 » sous `manque_3j` ; « J'ai compris », « J'ai une question »,
« J'ai besoin d'aide » (`messages.feedback` : `compris`, `question`, `aide`) sous les vocaux
de la liste `AVEC_RETOUR` (`apps/backend/app/catalogue.py`) ; aucun bouton sous la bienvenue.

### Alertes

`missed_7d`, `growth_stagnation`, `growth_surveiller`, `growth_orient`,
`birth_cert_missing`, `screening_due`, `referral`, `reply_unavailable`.
Statuts : `open`, `acknowledged`, `resolved`.

### Croissance

- z-score OMS : `z = ((mesure / M)^L − 1) / (L × S)`.
- `status` : `normal`, `a_surveiller` (z < −2 ou IMC > +2), `a_orienter` (z < −3).
- `status_indicator` : `poids`, `taille` ou `imc` (le plus grave des trois).
- `trend` : `ok`, `stagnation`, `chute` (poids identique ou en baisse après un
  mois, ou chute d'une ligne de z).
- Taille et IMC : table `0-2` avant 24 mois, `2-5` à partir de 24 mois.

---

## 7. Audio

- Source : `voix/audio/messages/*.ogg` (WhatsApp et lecture dans l'application).
- Catalogue : `voix/audio/messages/index_messages.json`, avec pour chaque message
  la liste des variantes (`prenom`, `centre`, `ogg`, `wav`, `duree_s`).
- L'application copie les `.ogg` et l'index dans `public/voix/audio/messages/` et
  `src/data/` via `npm run sync` (lancé aussi avant `dev` et `build`).
- Résolution côté application : `lib/voix.ts` normalise le prénom
  (`Kossi` → `Kosi`) et le centre (`Bè-Kpota` → `be_kpota`).
- **Ne pas reconstruire un nom de fichier à la main** : partir de l'`id` du
  catalogue et prendre le champ `ogg`.
- WhatsApp : téléverser le `.ogg` (endpoint médias) puis envoyer un message
  `audio` avec l'id du média, puis le message à boutons s'il en a (voir section 6).
  Après la bienvenue, le backend envoie aussi le carnet de l'enfant en PDF.
- Le backend résout le fichier depuis le catalogue (`template_code` + prénom +
  centre), pas depuis la base ; il écrit le chemin du `.ogg` envoyé dans
  `messages.audio_url` au moment de l'envoi.
- Licence des voix : Meta MMS-TTS (`facebook/mms-tts-ewe`), CC BY-NC 4.0. La
  mention doit apparaître dans les crédits de la plateforme.

---

## 8. Parcours d'intégration, écran par écran

### 8.1 Inscription de l'enfant

Dans l'application : `POST /app/enfants` (backend), avec l'accord de la mère (`consentement: true`, recueilli après le vocal de consentement ; sans lui, 422). Il gère l'anti-doublon (même
prénom, date de naissance et téléphone : le dossier existant est complété), les vaccins
déjà faits, la première pesée, le message `WELCOME` et `run_rules` pour l'enfant. Ce
qui suit décrit ce que fait la base.

Champs indispensables : `first_name`, `birth_date`, `sex`, `center_id`,
`zone_id`, `daycare_id` (optionnel), `has_birth_certificate`, un responsable
(`guardians`) avec `phone`, `language`, `channel_pref`.

Les listes de centres, zones et garderies se lisent depuis `v_health_centers`,
`v_zones` et `v_daycares` (les tables sont protégées par RLS).

À l'insertion :

1. `qr_token` est généré automatiquement.
2. Le déclencheur `children_generate_appointments` crée les 23 rendez-vous
   (sauf si `is_demo`).
3. Les dates sont calculées depuis `birth_date` et `vaccine_schedule.age_days`.

```ts
const { data: child } = await supabase
  .from("children")
  .insert({
    first_name,
    birth_date,
    sex,
    center_id,
    zone_id,
    daycare_id,
    has_birth_certificate: false,
  })
  .select("id, qr_token")
  .single();
```

> Avec RLS active et aucune politique, cette insertion doit passer par une route
> serveur (service role) ou par une politique `insert` pour le rôle `agent`.

### 8.2 Carnet de l'enfant

Lire `calendrier_vaccinal` (référence) et `appointments` (état réel) :

```ts
const [{ data: calendrier }, { data: rdv }] = await Promise.all([
  supabase.from("calendrier_vaccinal").select("*").order("contact"),
  supabase
    .from("appointments")
    .select("id, schedule_id, due_date, status, done_at")
    .eq("child_id", childId),
]);
```

Statut affiché : `done` → fait, `due_date` dépassée et `planned` → en retard,
sinon à venir.

### 8.3 Scan QR et vaccin prérempli

Dans l'application, la carte imprimée et la carte envoyée en PDF portent dans leur QR
l'**identifiant de l'enfant** (`children.id`), sans autre donnée ; le scan ouvre le carnet
parmi les enfants que la RLS laisse voir, ou demande un accès « hors centre » de 12 heures
(`POST /app/hors-centre`). L'ancienne approche par `qr_token`, côté serveur :

```ts
// route serveur
const { data } = await admin
  .from("children")
  .select("id, first_name, birth_date, sex, center_id, has_birth_certificate")
  .eq("qr_token", token)
  .maybeSingle();
```

Doses dues : rendez-vous `planned` avec `due_date <= today`, triés par date. À la
confirmation, passer `status = 'done'` et `done_at = today` (application :
`POST /app/enfants/{id}/vaccins`).

### 8.4 Pesée et courbe

Application : `POST /app/enfants/{id}/pesees` (backend), qui lance aussi `run_rules` pour
l'enfant. Les quatre courbes OMS ne sont montrées qu'à l'agent de santé ; l'éducatrice
saisit la pesée du mois sans voir la courbe.

```ts
const { data } = await supabase
  .from("weigh_ins")
  .insert({
    child_id: childId,
    measured_at,
    weight_kg,
    height_cm, // recommandé : déclenche taille et IMC
  })
  .select("weight_kg, height_cm, z_score, height_z, bmi, bmi_z, trend, status, status_indicator")
  .single();
```

Le déclencheur calcule l'âge, les trois z-scores, le statut et la tendance.
Pour la courbe, lire `oms_reference` filtré sur le sexe et les mois 0-60, puis
tracer `sd3neg`, `sd2neg`, `sd0`, `sd2`, `sd3` et les points de l'enfant.

### 8.5 Journal des messages

`v_message_log` + résolution audio (section 7). Chaque ligne peut être écoutée
sans téléphone. Les réponses 1 / 2 s'affichent depuis `response_key`.

### 8.6 Alertes

L'application lit la table `alerts` (filtrée par rôle et par centre, `sql/17_alertes_risque.sql`)
et traite une alerte par `POST /app/alertes/{id}` (`prise_en_charge` ou `resolue`). Les alertes
se ferment seules quand leur cause disparaît. Les alertes de croissance n'existent qu'après un
`run_rules` ou une pesée.

### 8.7 Tableau de bord

Lire les vues `v_*` (section 4). Ne jamais interroger les tables brutes pour
l'agrégation : les vues portent les définitions (seuils, cohortes, dénominateurs).

### 8.8 Commandes de démonstration

`v_demo_child` + `run_rules`, `demo_fast_forward`, `demo_reset_child`. À réserver
au mode démo (voir section 11).

---

## 9. Circuit WhatsApp (backend)

1. **La base prépare.** `run_rules` insère dans `messages` des lignes
   `status = 'scheduled'` avec `template_code` et `scheduled_for`.
2. **Le backend envoie.** Toutes les minutes :
   - lire `messages` où `status = 'scheduled'` et `scheduled_for <= now()` ;
   - résoudre l'audio depuis le catalogue (`template_code` + prénom + centre) ;
   - téléverser l'audio ;
   - envoyer sur WhatsApp ;
   - passer `status = 'sent'`, `sent_at = now()`.
3. **Le backend reçoit les réponses.** Webhook boutons :
   - `1` → `response_key = 1`, envoyer `reponse_vient` ;
   - `2` → `response_key = 2`, envoyer `reponse_empechement` ; la base crée l'alerte
     `reply_unavailable` pour l'agent du centre ;
   - mettre `responded_at` ;
   - boutons de retour : `feedback` ; « question » et « aide » créent une ligne
     `family_requests` pour l'agent du centre ;
   - « 0 » : la famille ne reçoit plus d'annonces.
4. **Accusés.** Mettre à jour `delivered` / `listened` / `failed` selon les
   événements WhatsApp.

Ordre et heures : la bienvenue part toujours en premier ; les messages automatiques
partent entre 8 h et 19 h (heure de Lomé) ; les rappels J-2, J-1, J0 seulement le jour
prévu. Fenêtre de 24 h de WhatsApp : modèle d'invitation, puis le vocal (détail dans
`apps/backend/README.md`).

Le backend se connecte à Postgres (`DATABASE_URL`) et n'utilise la clé service role que
pour créer les comptes dans Supabase Auth. Aucune clé WhatsApp dans le navigateur.

---

## 10. Rôles et sécurité

- `profiles.role` : `agent`, `educatrice`, `pilotage` (UNICEF + administration, rôle global).
- `profiles.id` = `auth.users.id`.
- Le rôle `pilotage` est global : il ne lit pas les tables nominatives des enfants
  (`children`, `guardians`, `appointments`, `weigh_ins`, `messages`, `alerts`) ; il lit les
  vues agrégées, les structures, les comptes, les annonces et les alertes graves des garderies.
- Fonctions du moteur (`run_rules`, `demo_fast_forward`, `demo_reset_child`,
  `ack_alert`, `resolve_alert`) : fermées à `anon` ; chacune vérifie l'appelant
  (`sql/04_rules.sql`, 3 décembre) :
  - serveur (connexion directe sans jeton) : tout ;
  - `agent` : enfants et alertes « agent » de son centre ; `run_rules` sans enfant
    (tout le district) reste réservé au serveur ;
  - `educatrice` : alertes « éducatrice » de sa garderie ; `pilotage` : rien.
- `demo_envoyer` et `demo_reset_envoi` (backend) ne s'appellent que depuis le serveur ;
  le backend vérifie d'abord que l'utilisateur est l'agent du centre de l'enfant.
- Démo coupée en production : `update parametres set valeur = 'false' where cle = 'demo_active';`
- Les écritures des agents passent toutes par le backend, qui vérifie la session et le rôle.
- Le token QR ne doit jamais être exposé dans une vue publique : passer par une
  route serveur authentifiée.

---

## 11. Déploiement

1. **Supabase** : appliquer tous les scripts de `sql/`, dans l'ordre de `sql/README.md`
   (`01` à `37`), puis `npm run db:reference`. En une commande : `cd scripts && npm run db:init`
   (jusqu'à `38`).
2. **Plateforme** : renseigner `NEXT_PUBLIC_SUPABASE_URL` et la clé publishable.
3. **Serveur** : ajouter `SUPABASE_SERVICE_ROLE_KEY` (jamais dans le client).
4. **WhatsApp** : variables du fournisseur côté serveur uniquement.
5. **Audio** : `npm run audio:sync` avant le build (déjà en `prebuild`).

---

## 12. Recette d'intégration

À vérifier dans cet ordre :

- [ ] `calendrier_vaccinal` renvoie 23 lignes, `statut = validé`.
- [ ] `oms_reference` renvoie 3 indicateurs × 2 sexes × 61 mois.
- [ ] Inscription d'un enfant : `qr_token` créé, 23 rendez-vous générés.
- [ ] Scan du QR : l'enfant est retrouvé, les doses dues sont proposées.
- [ ] Confirmation d'une dose : `appointments.status = done`.
- [ ] Pesée avec taille : `z_score`, `height_z`, `bmi`, `bmi_z`, `status` et
  `status_indicator` renseignés.
- [ ] `run_rules` crée un message `J-2` pour un rendez-vous à J+2.
- [ ] `demo_fast_forward(child, 'J-2')` renvoie `rappel J-2 : 1`.
- [ ] `demo_fast_forward(child, 'MISSED_3')` crée `MISSED_3` et une alerte.
- [ ] `v_message_log` affiche le message, l'audio se lit.
- [ ] `v_alerts_list` affiche l'alerte, `ack_alert` la passe en `acknowledged`,
  `resolve_alert` en `resolved`.
- [ ] Le dashboard reflète les changements au prochain rafraîchissement (15 s).

Enfant de démo : `v_demo_child` (Kossi, Bè-Kpota). Son prochain contact est à J+2,
contacts 1 à 3 déjà faits, deux pesées avec stagnation.

---

## 13. Points ouverts

- `messages.audio_url` est rempli par le backend au moment de l'envoi (chemin du `.ogg`).
- Le déparasitage et le rappel vitamine A ont leurs audios depuis le 4 décembre
  (`rappel_deparasitage`, `rappel_vitamine_a`) ; `nutrition_suivi` reste à enregistrer,
  et la règle R14 reste coupée en attendant.
- Les rappels J-1 / J0 sont disponibles pour les 7 centres de santé de la démo
  (Bè-Kpota, Sylvanus Olympio, Hanoukopé, Adidogomé, Agoè, Djidjolé, Baguida) ; un
  centre créé par le pilotage n'a pas d'audio, donc ses rappels citant le centre ne
  partent pas (jamais avec le nom d'un autre centre).
- **Le seed ne contient pas de taille.** Les 300 enfants fictifs n'ont qu'une courbe
  de poids : ni z-score de taille, ni IMC. L'enfant de démonstration, lui, a deux
  mesures avec taille (`sql/05_demo.sql`), et toute pesée saisie dans l'application
  calcule les trois indicateurs. Générer une taille plausible par âge dans le seed
  reste à faire, avant un pilote sur des données réelles.
- Les écritures des agents ne sont pas régies par des politiques RLS : elles passent
  toutes par le backend, qui vérifie la session et le rôle. Seules les **lectures**
  sont filtrées, par les politiques de `06_securite_roles.sql`.
- Le QR porte l'identifiant de l'enfant : la recherche se fait parmi les enfants que
  la RLS laisse voir au compte connecté, ou par un accès « hors centre » noté au journal.
- `v_child_risk` (score par enfant) n'est pas exposée au navigateur ; le Pilotage ne
  lit que `v_risk_by_zone`, agrégée par zone et sans aucun nom.
