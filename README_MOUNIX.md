# Mise à jour du 6 décembre : instructions de déploiement

Cette mise à jour ajoute :

- le premier accès (mot de passe provisoire à changer, invitation par e-mail) ;
- la double authentification des trois rôles (pilotage, agent de santé, éducatrice) ;
- l'enfant reçu dans un autre centre ;
- l'espace famille ;
- la réimpression de la carte ;
- le récapitulatif à 6 ans ;
- les annonces vocales enregistrées au micro par le pilotage.

Ajouts des 8 et 9 décembre :

- les pages légales pour Meta (`/confidentialite`, `/conditions`, `/suppression-donnees` avec un formulaire de demande de suppression, script 36) ;
- le silence à l'inscription : le jour même, seule la bienvenue part (script 37) ;
- le carnet de l'enfant en PDF (carte recto verso et calendrier des vaccins), envoyé sur WhatsApp juste après la bienvenue ;
- les boutons « J'ai compris / J'ai une question / J'ai besoin d'aide » seulement sous les vocaux qui demandent quelque chose à la famille (pas sous la bienvenue).

Ce qui reste ouvert au 9 décembre est listé dans `README_FINALE.md`, section 9.

Suivre les étapes **dans l'ordre** : la base d'abord, puis le backend, puis le frontend. Si le frontend part avant la base, plus personne ne pourra se connecter : la connexion lit la fonction `etat_session`, créée par le script 30.

---

## 0. Avant tout : vérifier la base qui contient la démo

`db:6dec` ne crée **aucune donnée de démonstration** : il ajoute seulement les tables et fonctions des scripts 30 à 35. Une base neuve, ou une base différente de celle utilisée avant, reste vide.

Dans le **même projet Supabase** que `NEXT_PUBLIC_SUPABASE_URL` (Vercel), exécuter :

```sql
select (select count(*) from public.children)                as enfants,
       (select count(*) from public.children where is_demo)  as enfants_demo,
       (select count(*) from public.profiles)                as profils,
       (select count(*) from public.zones)                   as zones;

select * from public.v_demo_banner;   -- doit afficher 300 enfants de démonstration
```

- **`enfants_demo = 300`** : la démo est là. Le problème vient plutôt de la session (2FA / premier accès) ou d'une variable d'environnement, pas du seed.
- **`enfants_demo = 0`** : la base n'a pas le seed. C'est le cas le plus probable si la branche de Mouni a été déployée sur une **nouvelle base**.
- **`profils = 0`** : les comptes de démo manquent aussi ; voir la section « Comptes de démonstration » du `README.md`.

### Remettre les données de démonstration

Sur une base **de démonstration** (jamais sur une base contenant de vrais dossiers) :

```bash
cd scripts
npm install
npm run db:demo
```

`db:demo` recharge le seed des 300 enfants, remet l'enfant du pitch dans sa situation, réinstalle les référentiels, les profils de démo (si les trois utilisateurs existent dans Supabase Auth) et rejoue 30 à 35. Le seed supprime uniquement les enfants `is_demo` avant de les recréer.

Si la base n'a même pas le schéma (base neuve), utiliser plutôt :

```bash
npm run db:init
```

`db:init` installe tout, du schéma au seed et aux scripts 30 à 35.

**Vérifier avant de lancer** que `scripts/.env.local` pointe bien vers le même projet Supabase que Vercel (`NEXT_PUBLIC_SUPABASE_URL`) et que Render (`SUPABASE_URL`, `DATABASE_URL`). Sinon, les scripts restaurent une base que l'application ne lit pas.

---

## 1. Base Supabase : scripts 27 à 35

Les scripts `27` à `29` (WhatsApp, retours des familles, relance par appel) sont maintenant rejoués par `db:6dec` **avant** les scripts `30` à `35`. Ils sont tous rejouables : on peut les relancer sans risque. C'est ce qu'il faut faire si l'application affiche `column messages.feedback does not exist` ou si « Annonces vocales » n'a pas ses tables.

| Script | Ce qu'il ajoute |
|---|---|
| `sql/27_fenetre_whatsapp.sql` | Fenêtre de 24 h WhatsApp, `whatsapp_contacts` |
| `sql/28_retours_familles.sql` | Colonnes `messages.feedback`, `feedback_at`, `buttons_wa_id` ; table `family_requests` |
| `sql/29_relance_appel.sql` | Colonnes d'appel WhatsApp (`call_status`, etc.) |
| `sql/30_premier_acces_double_auth.sql` | Mot de passe provisoire, double authentification, fonction `etat_session`, nouvelles actions du journal |
| `sql/31_acces_hors_centre.sql` | Table `acces_hors_centre` (enfant reçu en visite dans un autre centre) |
| `sql/32_espace_famille.sql` | Table `liens_famille` (liens de l'espace famille) |
| `sql/33_annonces_enregistrees.sql` | Table `annonces_audio`, tranche d'âge des annonces, nouvelle fonction `familles_cibles` |
| `sql/34_double_auth_tous.sql` | Double authentification pour pilotage, agent et éducatrice ; retrait de l'exemption des comptes de démo |
| `sql/35_code_email_2fa.sql` | Code à 6 chiffres par e-mail comme alternative au QR code : table `sessions_2fa`, `session_autorisee()` accepte une session vérifiée par e-mail |
| `sql/36_demandes_suppression.sql` | Table `demandes_suppression` et fonction `demander_suppression()` pour la page publique `/suppression-donnees` (8 décembre) |
| `sql/37_silence_inscription.sql` | Le jour de l'inscription, seule la bienvenue part ; les autres vocaux sont décalés au lendemain (8 décembre) |
| `sql/38_suivi_premier_passage.sql` | Enfant inscrit par une garderie : pas de rappels de vaccin, d'acte, de croissance, de vitamine A ni de déparasitage avant son rattachement à un centre de santé (9 décembre) |
| `sql/39_mot_de_passe_oublie.sql` | Table `reinitialisations_mdp` pour « Mot de passe oublié ? » (codes à 6 chiffres, gardés en empreinte) (9 décembre) |

**Attention :** `db:6dec` s'arrête à 35. Passer ensuite 36 à 39 : `npm run db:8dec` (36 et 37) puis `npm run db:9dec` (37 à 39), ou les quatre dans le SQL Editor (option B), puis vérifier (plus bas).

### Option A : avec Node (recommandé)

```bash
cd scripts
npm install            # une seule fois
npm run db:6dec
```

Pour la connexion, il faut, au choix :

- `SUPABASE_DB_URL` : la chaîne complète du pooler, prise dans Supabase > Project Settings > Database > Connection string, mode « Session » ;
- ou `SUPABASE_DB_PASSWORD` avec `SUPABASE_POOLER_HOST`.

Le détail est en tête de `scripts/apply-sql.mjs`.

```bash
SUPABASE_DB_URL="postgresql://postgres.<ref>:<mot-de-passe>@<hote-pooler>:5432/postgres" npm run db:6dec
```

### Option B : dans le SQL Editor de Supabase

Ouvrir chaque fichier, copier tout son contenu dans le SQL Editor, puis cliquer sur « Run ». Respecter l'ordre : `27`, `28`, `29`, `30`, `31`, `32`, `33`, `34`, `35`, puis `36`, `37`, `38` et `39`.

### Vérifier

Dans le SQL Editor :

```sql
-- Les trois comptes de démo ne sont plus exemptés : 3 lignes avec sans_double_auth = false.
select email, role, sans_double_auth from profiles
 where email in ('agent@example.com', 'educatrice@example.com', 'pilotage@example.com');

-- Familles d'un enfant de moins d'un an (doit afficher un nombre, pas une erreur).
select count(*) from familles_cibles(null, null, 0, 11);

-- Rôles soumis à la double authentification (doit afficher « pilotage,agent,educatrice »).
select valeur from parametres where cle = 'double_auth_roles';

-- Retours des familles et annonces enregistrées (scripts 28 et 33).
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'messages'
   and column_name in ('feedback', 'feedback_at', 'buttons_wa_id', 'call_status');
select to_regclass('public.family_requests') as family_requests,
       to_regclass('public.annonces_audio') as annonces_audio;
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'annonces'
   and column_name in ('age_min_mois', 'age_max_mois');

-- Code e-mail (script 35) : la table existe ; elle se remplit à la connexion.
select to_regclass('public.sessions_2fa') as sessions_2fa;

-- Demandes de suppression (script 36) : doit afficher demandes_suppression, pas null.
select to_regclass('public.demandes_suppression') as demandes_suppression;

-- Silence à l'inscription (script 37) : doit renvoyer une ligne.
select tgname from pg_trigger where tgname = 'silence_inscription';

-- Suivi à partir du premier passage au centre (script 38) : doit renvoyer une ligne.
select tgname from pg_trigger where tgname = 'suivi_premier_passage';

-- Mot de passe oublié (script 39) : doit afficher reinitialisations_mdp, pas null.
select to_regclass('public.reinitialisations_mdp') as reinitialisations_mdp;
```

### Si les données existent mais ne s'affichent pas

Les scripts 30, 34 et 35 font passer toutes les lectures par `mon_role()`. Si la session n'est pas autorisée (`must_change_password` encore vrai, ou double authentification non terminée), la base renvoie zéro ligne : on croit que les données ont disparu, alors qu'elles sont encore là.

```sql
select email, role, active, must_change_password, sans_double_auth
  from public.profiles
 where lower(email) in ('agent@example.com', 'educatrice@example.com', 'pilotage@example.com');
```

Attendu pour les trois comptes de démo : `active = true`, `must_change_password = false`, `sans_double_auth = false`. Sinon :

```sql
update public.profiles
   set active = true, must_change_password = false, sans_double_auth = false
 where lower(email) in ('agent@example.com', 'educatrice@example.com', 'pilotage@example.com');
```

Puis se déconnecter complètement et se reconnecter. Si le pilotage a déjà enregistré une application d'authentification et demande un code que personne ne peut fournir, supprimer ses facteurs TOTP dans **Authentication → Users** du compte de démo, puis se reconnecter.

### Réglages possibles

```sql
-- Dépannage exceptionnel : retirer un rôle de la double authentification
-- (ne pas laisser ainsi en production).
update parametres set valeur = 'pilotage' where cle = 'double_auth_roles';

-- Durée d'ouverture du carnet d'un enfant reçu dans un autre centre (12 heures par défaut) :
update parametres set valeur = '24' where cle = 'acces_hors_centre_h';

-- Démo avec un seul compte de pilotage (sinon une autre personne doit valider chaque annonce) :
update parametres set valeur = 'false' where cle = 'annonces_validation_par_un_autre';
```

### Authentification Supabase

Dans Supabase, ouvrir Authentication > Multi-Factor (ou Sign In / Providers, selon la version de la console) et vérifier que **TOTP** est activé. C'est le réglage par défaut. Sans lui, aucun compte ne pourra enregistrer son application d'authentification. L'option « code par e-mail » utilise le SMTP Gmail de la section 2 ; elle ne dépend pas de TOTP.

---

## 2. Gmail : mot de passe d'application

Il sert aux e-mails d'invitation, de nouveau mot de passe provisoire et de code à 6 chiffres pour la double authentification par e-mail. Utiliser une adresse Gmail dédiée au projet plutôt qu'une adresse personnelle.

**État au 9 décembre : les e-mails partent avec l'API Gmail** (`GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, et `SMTP_UTILISATEUR` comme adresse d'expédition), décrite dans `apps/backend/README.md`. C'est la seule méthode possible sur l'offre gratuite de Render, qui bloque le SMTP (ports 25, 465, 587) ; l'essai en SMTP avait d'ailleurs été refusé par Gmail (`535-5.7.8`). Le mot de passe d'application ci-dessous ne sert qu'au SMTP (backend en local, ou Render payant).

1. Se connecter au compte Google qui enverra les e-mails.
2. Ouvrir Compte Google > Sécurité, puis activer la **validation en deux étapes**. Le mot de passe d'application n'existe pas sans elle.
3. Ouvrir Compte Google > Sécurité > **Mots de passe des applications** (ou aller directement sur `myaccount.google.com/apppasswords`).
4. Créer un mot de passe nommé `devi-backend`. Google affiche 16 lettres, une seule fois : les copier tout de suite.

Ne jamais mettre ce mot de passe dans git : seulement dans Render, ou dans `apps/backend/.env` en local, qui est ignoré par git.

Gmail limite les envois à environ 500 e-mails par jour, ce qui suffit pour le pilote.

---

## 3. Backend (Render)

### Variables d'environnement à ajouter

Dans Render, ouvrir le service backend, puis l'onglet Environment.

| Variable | Valeur |
|---|---|
| `SMTP_HOTE` | `smtp.gmail.com` |
| `SMTP_PORT` | `587` |
| `SMTP_UTILISATEUR` | l'adresse Gmail du projet |
| `SMTP_MOT_DE_PASSE` | le mot de passe d'application (16 lettres, sans espaces) |
| `SMTP_EXPEDITEUR` | facultatif, par exemple `ɖevi ƒe agbalẽ <adresse@gmail.com>` |
| `APP_URL` | l'adresse publique du frontend, par exemple `https://devi-fe-agbale.vercel.app` (sans `/` final) |
| `MOT_DE_PASSE_PROVISOIRE_H` | facultatif, `72` par défaut |
| `LIEN_FAMILLE_JOURS` | facultatif, `30` par défaut |

`APP_URL` est indispensable : c'est l'adresse mise dans les e-mails (page de connexion) et dans les liens de l'espace famille envoyés sur WhatsApp. Laissée à `http://localhost:3000`, elle donnerait aux familles un lien qui ne marche pas.

Sur l'offre gratuite de Render, remplacer les variables `SMTP_HOTE`, `SMTP_PORT` et `SMTP_MOT_DE_PASSE` par `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` et `GMAIL_REFRESH_TOKEN` (garder `SMTP_UTILISATEUR` = l'adresse d'expédition) : voir `apps/backend/README.md`.

Les variables déjà en place ne changent pas : `DATABASE_URL`, `ADMIN_TOKEN`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` et les variables `WHATSAPP_*`.

### Déployer

Lancer « Manual Deploy > Deploy latest commit », ou pousser sur la branche suivie par Render. La nouvelle dépendance `av` (PyAV, conversion des enregistrements en vocal WhatsApp) est dans `apps/backend/requirements.txt` : Render l'installe tout seul. Le paquet contient FFmpeg et libopus, donc rien à installer sur le serveur. Depuis le 9 décembre, `pillow` et `segno` (carnet PDF et QR code envoyés après la bienvenue) s'installent de la même façon ; les polices Noto Sans sont dans `apps/backend/app/ressources/`.

### Vérifier

```bash
curl https://<backend>.onrender.com/sante
```

La documentation interactive, sur `https://<backend>.onrender.com/docs`, doit lister les nouvelles routes :

- `/app/hors-centre` ;
- `/app/enfants/{id}/lien-famille` ;
- `/famille/{jeton}` ;
- `/app/annonces/enregistrement`.

### En local

```bash
cd apps/backend
cp .env.example .env      # si ce n'est pas déjà fait, puis remplir les variables SMTP et APP_URL
uv sync
uv run uvicorn app.main:app --reload
uv run pytest -q          # tests unitaires ; avec TEST_DATABASE_URL, aussi le circuit complet (apps/backend/README.md)
```

---

## 4. Frontend (Vercel)

**Aucune nouvelle variable d'environnement.** Les quatre variables existantes suffisent :

- `NEXT_PUBLIC_SUPABASE_URL` ;
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` ;
- `BACKEND_URL` ;
- `BACKEND_TOKEN`.

La page publique de l'espace famille (`/famille/...`) lit le backend avec `BACKEND_URL` et `BACKEND_TOKEN`, côté serveur seulement.

Déployer en poussant sur la branche suivie par Vercel, ou avec « Redeploy ».

En local :

```bash
cd apps/frontend
npm install
npm run dev
```

L'enregistrement des annonces au micro demande une page en HTTPS, ou `localhost` : le navigateur refuse le micro ailleurs.

---

## 5. Essais après le déploiement

À faire dans cet ordre, avec de vrais comptes.

1. **Connexion des comptes de démo** (`agent@`, `educatrice@`, `pilotage@example.com`) : depuis le script 34, elle demande aussi la double authentification (QR code à la première connexion, puis code à 6 chiffres), comme les autres comptes.
2. **Premier accès** :
   - en pilotage, ouvrir Comptes et créer un compte agent avec une vraie adresse e-mail ;
   - l'e-mail d'invitation doit arriver avec le mot de passe provisoire (regarder aussi dans les spams) ;
   - se connecter avec ce compte : l'application demande de choisir un nouveau mot de passe (10 caractères au moins, des lettres et des chiffres).
   - **mot de passe oublié** : sur la page de connexion, « Mot de passe oublié ? », entrer l'adresse du compte ; le code à 6 chiffres arrive par e-mail ; le saisir avec un nouveau mot de passe ; « Mot de passe changé » s'affiche ; se connecter avec le nouveau mot de passe (la double authentification est toujours demandée). Avec une adresse sans compte, l'écran dit la même chose et aucun e-mail ne part.
3. **Double authentification** :
   - pour **chaque rôle** (pilotage, agent de santé, éducatrice), se connecter avec un compte ;
   - un compte neuf : après le changement du mot de passe, l'application propose deux choix : QR code à scanner avec Google Authenticator, Microsoft Authenticator ou une application équivalente, **ou** code à 6 chiffres reçu par e-mail ;
   - un compte existant, y compris les trois comptes de démo : l'application propose directement ces deux choix à la prochaine connexion (le mot de passe actuel est conservé) ;
   - pour le choix e-mail : cliquer sur « Je préfère recevoir un code par e-mail », attendre le message, saisir le code ;
   - aux connexions suivantes, elle demande le code à 6 chiffres (application ou e-mail selon le choix).
4. **Enfant d'un autre centre** :
   - avec un agent d'un autre centre, ouvrir la page Scanner et saisir le code d'une carte ;
   - choisir le motif, puis ouvrir le carnet ;
   - un bandeau jaune indique le centre de l'enfant et propose « Transférer le suivi dans mon centre » ;
   - l'ouverture apparaît dans l'historique du dossier.
5. **Carte perdue** : sur la page Scanner, utiliser « Carte perdue » et chercher par numéro de téléphone, puis imprimer la carte.
6. **Espace famille** :
   - dans le carnet, cliquer sur « Espace famille » ;
   - si la mère a écrit au numéro du projet dans les dernières 24 heures, le lien part sur WhatsApp ; sinon, envoyer le lien proposé depuis son propre téléphone ;
   - ouvrir le lien sur un téléphone : on doit voir les vaccins et les courbes ;
   - écrire « carnet » au numéro WhatsApp du projet : un lien revient pour chaque enfant inscrit avec ce numéro.
7. **Récapitulatif à 6 ans** : dans le carnet d'un enfant de 5 ans ou plus, cliquer sur « Récapitulatif 6 ans », puis imprimer.
8. **Annonce enregistrée** :
   - en pilotage, ouvrir Annonces vocales et choisir « Enregistrer votre message » ;
   - autoriser le micro, enregistrer, réécouter, puis choisir la zone et l'âge des enfants ;
   - cliquer sur « Enregistrer l'annonce » ;
   - avec un **deuxième** compte de pilotage, écouter le vocal dans « Annonces à valider », puis cliquer sur « Valider et envoyer » et confirmer.

   Avec `DESTINATAIRES_AUTORISES`, seuls les numéros de l'équipe reçoivent vraiment le vocal.
9. **Inscription avec le vrai WhatsApp** (numéro de l'équipe) : le vocal de bienvenue arrive seul, sans boutons, puis le PDF `carnet-<code>.pdf` ; aucun autre vocal le même jour. Avant d'enregistrer, l'encadré **« Accord de la mère »** doit être visible : le vocal en éwé se lit, la case « La mère a donné son accord » est obligatoire, et le bouton d'inscription reste désactivé sans elle.
10. **Enfant de garderie vu au centre** : avec le compte éducatrice, inscrire un enfant ; avec le compte agent, scanner sa carte, « Ouvrir le carnet » : le bandeau dit « inscrit à la garderie …, pas encore rattaché à un centre de santé » ; noter un vaccin, puis « Rattacher à mon centre ». L'enfant apparaît dans la liste de l'agent ; l'éducatrice le voit toujours ; l'onglet Historique montre « rattaché à … ».
11. **Suppression des données** : ouvrir `/suppression-donnees`, envoyer une demande de test, puis vérifier dans le SQL Editor : `select * from demandes_suppression order by 1 desc limit 5;`.

---

## 6. Dépannage

| Symptôme | Cause probable |
|---|---|
| Plus personne ne peut se connecter, ou « Double authentification requise » partout | Scripts `30`/`34` pas passés, ou frontend déployé avant. Exécuter `npm run db:6dec`. |
| Un compte ne voit plus rien après la connexion | Session ouverte sans le code à 6 chiffres. Se déconnecter, puis se reconnecter. |
| Création de compte : « E-mail non configuré sur le serveur » | `SMTP_UTILISATEUR` ou `SMTP_MOT_DE_PASSE` absent sur Render. Le compte est quand même créé : transmettre le mot de passe affiché. |
| Création de compte : « L'e-mail n'a pas pu partir » | Mot de passe d'application faux, ou validation en deux étapes désactivée sur le compte Google. Voir les journaux Render (`devi.courriel`). |
| Gmail répond `535-5.7.8 Username and Password not accepted` | Le mot de passe d'application n'appartient pas au compte de `SMTP_UTILISATEUR`, ou il a été révoqué. Vérifier l'adresse du compte affichée en haut à droite de la page Google : recréer le mot de passe sous le bon compte, puis redéployer Render. |
| Gmail refuse l'expéditeur (`From`) | `SMTP_EXPEDITEUR` doit être la même adresse que `SMTP_UTILISATEUR` (ou une adresse autorisée dans « Envoyer en tant que »). Le laisser vide utilise `SMTP_UTILISATEUR`. |
| « Mot de passe provisoire expiré » | Plus de 72 heures écoulées. En pilotage, ouvrir Comptes et cliquer sur « Nouveau mot de passe ». |
| Changement du mot de passe refusé par Supabase | Mot de passe trop faible pour la politique Supabase (Authentication > Policies), ou identique à l'ancien. |
| Lien de l'espace famille vers `localhost` | `APP_URL` non renseignée sur Render. |
| Espace famille : « momentanément indisponible » | Backend Render endormi (offre gratuite). Recharger la page au bout d'une minute. |
| Annonces : `function familles_cibles(...) does not exist` | Script `33` pas passé. |
| `Lecture des messages : column messages.feedback does not exist` | Script `28` pas passé sur cette base. Relancer `npm run db:6dec` (il rejoue 27 à 35). |
| « Annonces vocales » n'affiche pas « Enregistrer votre message » | Ancien bundle/PWA en cache, ou mauvais déploiement. Recharger sans cache / désinstaller la PWA, puis vérifier que l'URL est bien `/pilotage/annonces` et que le commit déployé contient `components/enregistreur.tsx`. |
| Annonce enregistrée : route `/app/annonces/enregistrement` introuvable (404) | Backend Render pas redéployé avec le code du 6 décembre. Redéployer le backend. |
| Annonce enregistrée : `annonces_audio does not exist` | Script `33` pas passé. Relancer `npm run db:6dec`. |
| Le QR code 2FA ne s'affiche pas pour un agent/éducatrice | Script `34` pas passé, ou `double_auth_roles` encore à `pilotage`. Exécuter `npm run db:6dec`. |
| Le code 2FA par e-mail n'arrive pas | Vérifier `SMTP_*` sur Render et les spams ; le code expire en 10 minutes, utiliser « Renvoyer » (60 s entre deux envois). |
| « La vérification par e-mail a échoué » dès le clic | Le script `35_code_email_2fa.sql` n'a pas été exécuté (table `sessions_2fa` absente). Lancer `npm run db:6dec` ou le script `35`. |
| « envoi d'e-mail non configuré sur le serveur » | `SMTP_UTILISATEUR` ou `SMTP_MOT_DE_PASSE` absent sur Render. Le QR code reste disponible. |
| « Session sans identifiant de connexion » | Ancien jeton ouvert avant le déploiement : se déconnecter et se reconnecter. |
| « code expiré » ou « trop de tentatives » | Demander un nouveau code par e-mail ; 5 essais maximum par code. |
| Annonce enregistrée : « Micro refusé » | Autoriser le micro dans le navigateur (icône du cadenas dans la barre d'adresse). |
| Annonce enregistrée : « enregistrement illisible » | Navigateur trop ancien. Utiliser Chrome, Firefox ou Safari à jour. |

---

## 7. Sécurité, à faire rapidement

- **Régénérer le jeton WhatsApp** qui apparaissait sur la capture d'écran (Meta > WhatsApp > Configuration de l'API), puis mettre le nouveau dans `WHATSAPP_TOKEN` sur Render.
- **Mot de passe dans le `README.md` racine** : il n'y est plus dans la version actuelle, mais l'historique git garde les anciennes versions du fichier. Le changer quand même (Supabase > Project Settings > Database > Reset database password), puis mettre à jour `DATABASE_URL` sur Render.
- Ne jamais committer `apps/backend/.env`, `apps/frontend/.env.local` ni le mot de passe d'application Gmail.

---

## 8. Ce qui reste en attente

- **Appel vocal automatique** pour les mères sans WhatsApp : il faut d'abord choisir le fournisseur (Twilio, Africa's Talking, ou un partenariat avec Yas ou Moov).
- **Contenu du récapitulatif à 6 ans** : il est provisoire, Gerson doit le valider.
- **Scripts 36 et 37** : à vérifier sur Supabase (section 1).
- **Vrai numéro WhatsApp et modèle approuvé par Meta** : la démo réelle utilise encore le numéro de test.

Liste complète : `README_FINALE.md`, section 9.
