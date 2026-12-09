# Backend ɖevi ƒe agbalẽ (FastAPI)

Envoie sur WhatsApp les messages décidés par la base, et reçoit les réponses des familles.
C'est l'étape « Blaise » du circuit décrit dans `voix/README_voix.md` :

1. **La base décide** (Cherif) : `run_rules` écrit une ligne dans `messages`, statut `scheduled`.
2. **Le backend envoie** : il trouve le bon `.ogg` dans `index_messages.json` (selon le prénom et le centre), l'envoie, puis ses boutons s'il en a (« 1 » / « 2 » pour `manque_3j`, boutons de retour pour les vocaux de la liste `AVEC_RETOUR`, voir « Retours des familles »), et passe la ligne à `sent`. Après la bienvenue, il envoie aussi le carnet de l'enfant en PDF (voir « Inscription »).
   - Ordre : la bienvenue part toujours en premier ; les autres messages dans l'ordre de leur date prévue.
   - Heures : les messages automatiques (rappels, relance, acte, pesée, croissance, vitamine A, déparasitage, nutrition, annonces) partent entre `ENVOI_HEURE_DEBUT` et `ENVOI_HEURE_FIN` (8 h et 19 h, heure de Lomé) ; la bienvenue et les réponses aux boutons partent à toute heure.
   - Les rappels datés (« dans deux jours », « demain », « aujourd'hui » : J-2, J-1, J0) ne partent que le jour prévu.
3. **Le backend reçoit la réponse** : webhook WhatsApp. « 1 » ou « 2 » est enregistré dans `response_key`, puis `reponse_vient` ou `reponse_empechement` part aussitôt. Les accusés « distribué » et « lu » mettent à jour le statut (`delivered`, `listened`).
4. **La base alerte** (Cherif) : une réponse « 2 » doit créer l'alerte pour l'agent de santé.

Le backend ne calcule aucune règle. La seule source de vérité est la base de Cherif.

## Lancer

```bash
cd apps/backend
cp .env.example .env        # remplir DATABASE_URL et ADMIN_TOKEN
uv sync
uv run uvicorn app.main:app --reload --port 8000
```

Dans la base, une seule fois après les scripts de Cherif (`01`, `02`, `04`, `03`) :

```bash
psql "$DATABASE_URL" -f ../../sql/05b_whatsapp.sql     # colonnes wa_message_id, error, attempts
psql "$DATABASE_URL" -f ../../sql/06b_demo_envoi.sql   # boutons de démo avec envoi réel
psql "$DATABASE_URL" -f ../../sql/07b_app.sql          # taille mesurée à la pesée (height_cm)
psql "$DATABASE_URL" -f ../../sql/27_fenetre_whatsapp.sql   # fenêtre de 24 h (whatsapp_contacts, invited_at)
psql "$DATABASE_URL" -f ../../sql/28_retours_familles.sql   # boutons de retour (feedback, family_requests)
psql "$DATABASE_URL" -f ../../sql/29_relance_appel.sql      # relance par appel (autorisations, call_status)
psql "$DATABASE_URL" -f ../../sql/30_premier_acces_double_auth.sql  # premier accès, double authentification
psql "$DATABASE_URL" -f ../../sql/31_acces_hors_centre.sql  # enfant reçu dans un autre centre
psql "$DATABASE_URL" -f ../../sql/32_espace_famille.sql     # liens de l'espace famille
psql "$DATABASE_URL" -f ../../sql/33_annonces_enregistrees.sql  # annonces enregistrées au micro, ciblage par âge
psql "$DATABASE_URL" -f ../../sql/34_double_auth_tous.sql   # double authentification pour les trois rôles
psql "$DATABASE_URL" -f ../../sql/35_code_email_2fa.sql     # code de double authentification par e-mail
psql "$DATABASE_URL" -f ../../sql/36_demandes_suppression.sql  # demandes de suppression (page /suppression-donnees)
psql "$DATABASE_URL" -f ../../sql/37_silence_inscription.sql   # le jour de l'inscription, seule la bienvenue part
psql "$DATABASE_URL" -f ../../sql/38_suivi_premier_passage.sql # enfant de garderie : suivi de santé au premier passage au centre
psql "$DATABASE_URL" -f ../../sql/39_mot_de_passe_oublie.sql   # « Mot de passe oublié ? »
```

`37` et `38` se rejouent après `04_rules.sql` et `06b_demo_envoi.sql` ; `npm run db:9dec` passe 37, 38 et 39.

`30` à `33` (6 décembre) passent avant le déploiement de cette version : les comptes, l'espace famille et les annonces lisent leurs nouvelles tables.

`27` à `29` doivent être passés **avant** de déployer cette version du backend : l'envoi lit `whatsapp_contacts` et écrit `buttons_wa_id`, la relance lit les autorisations d'appel.

Déploiement sur Render et branchement de WhatsApp : `apps/docs/`.

## Modes

| `WHATSAPP_MODE` | Effet |
|---|---|
| `simulation` (par défaut) | Aucun appel à Meta. Les messages passent à `sent` avec `is_simulated = true`. Pour répéter la démo sans compte WhatsApp. |
| `live` | Envoi réel. Il faut `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET` et `WHATSAPP_VERIFY_TOKEN`. |

**`DESTINATAIRES_AUTORISES`** et **`ENVOI_FAMILLES`** : avec le vrai WhatsApp (`WHATSAPP_MODE=live`) et `ENVOI_FAMILLES=false` (par défaut, phase d'essai), seuls les numéros de `DESTINATAIRES_AUTORISES` reçoivent des messages. Avec `ENVOI_FAMILLES=true`, chaque famille réelle reçoit sur son numéro, mais jamais un enfant de démonstration (`is_demo`), sauf si son numéro est dans la liste ; `WHATSAPP_MODELE_INVITATION` devient alors indispensable. Les 300 enfants du seed ont de faux numéros : en démo, mettre ici uniquement les téléphones de l'équipe. En simulation, la liste est ignorée : tous les messages sont « envoyés » et s'affichent dans le téléphone simulé de l'application.

## E-mails (API Gmail, ou SMTP de Gmail)

Le backend envoie trois sortes d'e-mails : l'invitation à la création d'un compte, le nouveau mot de passe provisoire (valable `MOT_DE_PASSE_PROVISOIRE_H` heures, 72 par défaut, à changer dès la première connexion) et le code de connexion de la double authentification par e-mail.

Deux façons d'envoyer. **Sur une instance gratuite de Render, seule l'API Gmail marche** : Render bloque les ports SMTP (25, 465, 587) des services gratuits depuis septembre 2025, et l'envoi échoue alors avec `Network is unreachable` ou un délai dépassé.

### API Gmail en HTTPS (recommandé, prioritaire quand les trois variables sont remplies)

Une seule fois, connecté au compte Google qui envoie :

1. [console.cloud.google.com](https://console.cloud.google.com) : créer un projet (par exemple `devi-fe-agbale`).
2. **API et services > Bibliothèque** : activer **Gmail API**.
3. **Google Auth Platform** (écran de consentement OAuth) : type d'utilisateurs **Externe**, nom de l'application, adresse d'assistance. Puis **Audience > Publier l'application** pour passer en **En production**. En « Test », Google fait expirer l'autorisation au bout de 7 jours.
4. **Clients > Créer un client** : type **Application Web**, URI de redirection autorisé `https://developers.google.com/oauthplayground`. Noter l'ID client et le code secret.
5. [OAuth 2.0 Playground](https://developers.google.com/oauthplayground) : roue dentée > cocher **Use your own OAuth credentials** > coller l'ID et le secret. À l'étape 1, saisir le champ d'application `https://www.googleapis.com/auth/gmail.send`, **Authorize APIs**, choisir le compte Google ; à l'avertissement « Google n'a pas validé cette application » : **Paramètres avancés > Accéder à … (non sécurisé)**, autoriser. Étape 2 : **Exchange authorization code for tokens**, copier le **Refresh token**.
6. Sur Render : `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, et `SMTP_UTILISATEUR` = l'adresse de ce compte Google (adresse d'expédition). `SMTP_MOT_DE_PASSE` n'est plus utile.

Si les e-mails s'arrêtent avec `jeton Google refusé (400) ... invalid_grant` dans les logs : l'autorisation a été retirée (ou l'application était restée en « Test »). Refaire l'étape 5 et remplacer `GMAIL_REFRESH_TOKEN`.

### SMTP de Gmail (instance payante de Render, ou backend lancé en local)

1. Sur le compte Google qui envoie : activer la validation en deux étapes, puis créer un **mot de passe d'application** (Compte Google > Sécurité > Mots de passe des applications).
2. Sur Render : `SMTP_UTILISATEUR` (l'adresse Gmail), `SMTP_MOT_DE_PASSE` (le mot de passe d'application, 16 lettres), `SMTP_EXPEDITEUR` (facultatif : une autre adresse autorisée du même compte, l'adresse seule ; le nom affiché est toujours « ɖevi ƒe agbalẽ »).

Dans les deux cas, `APP_URL` = adresse publique de l'application (liens des e-mails). Sans rien de configuré, rien ne bloque : la réponse de `/admin/comptes` porte `invitation: "non_configuree"` et l'application affiche le message à transmettre soi-même. Gmail limite à environ 500 envois par jour.

## Retours des familles

Après les vocaux qui demandent quelque chose à la famille, le backend envoie trois boutons : « J'ai compris », « J'ai une question », « J'ai besoin d'aide ». La liste est fermée (`AVEC_RETOUR` dans `app/catalogue.py`, la même dans `apps/frontend/src/lib/voix.ts` pour le téléphone simulé ; un test vérifie qu'elles sont identiques) : `rappel_j2`, `rappel_veille`, `rappel_jour_j`, `acte_naissance`, `pesee`, `croissance`, `depistage`, `orientation`, `rappel_vitamine_a`, `rappel_deparasitage` et les conseils de nutrition. Pas de boutons après la bienvenue, `reponse_vient` / `reponse_empechement` (fin d'échange), les annonces de masse (réponse « 0 » pour se désabonner) ni les messages de l'appel vocal. `manque_3j` garde ses boutons « 1 » / « 2 ». Le corps du message à boutons est le texte éwé du vocal, prénom et centre remplis.

- Le vocal garde son identifiant dans `wa_message_id` (accusés « lu », « écouté ») ; le message à boutons a le sien dans `buttons_wa_id`.
- Le bouton touché est enregistré dans `messages.feedback`.
- « J'ai une question » et « J'ai besoin d'aide » créent une ligne `family_requests`, une seule par message et par type. L'application l'affiche à l'agent du centre de l'enfant, qui la marque traitée (`POST /app/demandes/{id}/traitee`).
- Le pilotage ne voit jamais ces demandes ni les retours : `family_requests` n'est lisible que par l'agent du centre de l'enfant (RLS, `sql/28_retours_familles.sql`).

Seul un bouton compte : un mot tapé (« aide ») n'est pas pris pour un retour.

## Enfant inscrit par une garderie

Un enfant inscrit par une éducatrice n'a pas de centre de santé. Son suivi de santé commence à son premier passage au centre : l'agent scanne sa carte (`POST /app/hors-centre`, accès de 12 heures), complète son dossier, puis le rattache à son centre (`POST /app/enfants/{id}/transfert`, qui renvoie `rattachement: true` et le note au journal). Avant, `sql/38_suivi_premier_passage.sql` n'écrit pas ses rappels de vaccin, « vaccin manqué », acte de naissance, croissance, vitamine A ni déparasitage ; après, pas de « vaccin manqué » pour un vaccin dû avant le rattachement.

## Inscription : bienvenue, puis carnet en PDF

- `POST /app/enfants` écrit le message `WELCOME` et lance `run_rules` pour l'enfant.
- Le jour de l'inscription, seule la bienvenue part : `sql/37_silence_inscription.sql` décale au lendemain, à leur heure, les messages des règles (acte de naissance, pesée, croissance, vitamine A, déparasitage, nutrition, relance) et n'écrit pas les rappels datés J-2, J-1, J0. La route note dans les journaux ce qui est en file, et un avertissement si un autre message est prévu le jour même (script 37 absent de la base).
- Juste après la bienvenue, `envoi.py` appelle `envoyer_carte_et_carnet` (`app/cartes.py`) : un PDF `carnet-<code>.pdf` avec la carte de suivi (recto, verso) et le calendrier des vaccins, le prochain rendez-vous dans la légende. Mêmes couleurs que la carte imprimée ; le QR ne porte que l'identifiant de l'enfant. Polices Noto Sans dans `app/ressources/` (ɖ, ƒ, ẽ). Un échec n'annule pas la bienvenue, déjà partie.

## Relance par appel WhatsApp

Un vocal resté sans écoute est relancé par un appel WhatsApp (Cloud API Calling de Meta). L'appel passe par WhatsApp : il ne joint pas une mère sans WhatsApp.

1. **Autorisation.** WhatsApp n'accepte un appel du projet que si la famille l'a autorisé. Dès qu'elle écrit au numéro (fenêtre de 24 h ouverte), le backend lui envoie la demande d'autorisation (`APPEL_PERMISSION_TEXTE`). Sa réponse arrive par le webhook et est enregistrée dans `whatsapp_contacts` : temporaire (7 jours), permanente ou refusée. Pas de nouvelle demande avant 7 jours, 30 jours après un refus ; WhatsApp en limite le nombre à 1 par 24 h et 2 par 7 jours.
2. **Choix des vocaux.** Toutes les `RELANCE_INTERVALLE_S` secondes, entre `APPEL_HEURE_DEBUT` et `APPEL_HEURE_FIN` (heure de Lomé) : un vocal `sent` ou `delivered`, envoyé il y a plus de `RELANCE_APPEL_DELAI_H` heures (et moins de 24 h de plus), jamais relancé, pour une famille qui a autorisé les appels. Un appel par jour au plus et par numéro. Les messages de fin d'échange (`reponse_vient`, `reponse_empechement`) ne sont jamais relancés.
3. **Appel.** Le backend ouvre une connexion WebRTC (`aiortc`), envoie son offre SDP avec l'appel, et reçoit la réponse SDP par le webhook `calls`. Il envoie du silence tant que la famille n'a pas décroché (WhatsApp coupe un appel sans son pendant 20 s), puis le vocal deux fois quand l'événement `ACCEPTED` arrive, puis raccroche. Durée maximale : 3 minutes.
4. **Résultat.** `messages.call_status` passe par `initiated`, `ringing`, `accepted`, puis `completed` (décroché ; le vocal passe à `listened`), `unanswered`, `rejected` ou `failed`.

Contraintes :
- **Un seul worker uvicorn** : les connexions WebRTC vivent dans le processus qui a lancé l'appel.
- Le serveur doit pouvoir **sortir en UDP** (ICE, SRTP). `APPEL_STUN` lui fait découvrir son adresse publique.
- Mode `live` seulement, avec un numéro dont l'indicatif autorise les appels du projet (pas le numéro de test américain), et une limite d'envoi Meta d'au moins 2 000 destinataires par jour.
- Quatre appels sans réponse de suite : WhatsApp retire l'autorisation de la famille.

Pour la démo : `POST /admin/relance?delai_h=0` appelle tout de suite pour les vocaux non écoutés, à toute heure.

## Fenêtre de 24 heures

WhatsApp n'accepte un vocal que si la famille a écrit au numéro du projet dans les 24 heures. Le webhook note l'heure de chaque message reçu dans `whatsapp_contacts`, quel qu'il soit.

Avec `WHATSAPP_MODELE_INVITATION` renseigné :

1. Fenêtre ouverte : le vocal part directement.
2. Fenêtre fermée : le backend envoie le modèle texte approuvé (« Votre centre de santé vous a laissé un message… ») et note `invited_at` sur le message, qui reste `scheduled`. Un seul modèle par numéro tant que la famille n'a pas répondu, même si plusieurs vocaux attendent.
3. La famille touche le bouton du modèle (ou écrit n'importe quoi) : le webhook relance l'envoi, les vocaux en attente partent dans l'ordre prévu.
4. Si Meta refuse un vocal avec l'erreur 131047 alors que la base croyait la fenêtre ouverte, le backend se rabat sur le modèle au lieu d'échouer.
5. Si le modèle ne peut pas être remis (accusé `failed`), les vocaux qui l'attendaient passent à `failed`.

Un vocal en attente garde la limite de `RETARD_MAX_H` comptée depuis sa date prévue : une « veille » dont la famille ouvre le modèle deux jours plus tard ne part plus.

Sans `WHATSAPP_MODELE_INVITATION`, le comportement est celui du numéro de test : le vocal part directement et échoue en `131047` si la fenêtre est fermée.

Garde-fous :
- un rappel prévu il y a plus de 24 h n'est plus envoyé ;
- après 3 échecs temporaires (réseau, limite de débit), le message passe à `failed` ;
- un prénom ou un centre sans audio enregistré met le message à `failed`, avec la raison dans `error`.

## Routes

| Route | Rôle |
|---|---|
| `GET /sante` | Vérifie la connexion à la base |
| `GET /webhook/whatsapp` | Vérification du webhook par Meta (`hub.verify_token`) |
| `POST /webhook/whatsapp` | Réponses et accusés WhatsApp (signature `X-Hub-Signature-256` vérifiée) |
| `POST /admin/envoyer` | Envoie tout de suite les messages dus |
| `POST /admin/regles?jour=2026-11-20` | Lance `run_rules` puis envoie |
| `POST /admin/demo/{child_id}/{J-2\|J-1\|J0\|MISSED_3\|MISSED_7}` | Avance rapide **avec envoi réel** |
| `POST /admin/demo/{child_id}/reset` | Remet l'enfant à zéro entre deux répétitions |
| `GET /admin/messages?statut=failed` | Journal des derniers messages |
| `POST /admin/appels/activer` | Active les appels WhatsApp sur le numéro (une fois, mode live) |
| `POST /admin/relance?delai_h=0` | Relance maintenant par appel ; avec `delai_h`, ignore le délai et les heures d'appel |
| `POST /simulation/reponse` `{"telephone": "...", "cle": 2}` | Simule la maman qui touche « 2 » (mode simulation) ; `cle: 0` : elle ne veut plus d'annonces. Ouvre aussi la fenêtre de 24 h |
| `POST /simulation/retour` `{"telephone": "...", "retour": "aide"}` | Simule un bouton de retour : `compris`, `question` ou `aide` (mode simulation) |
| `POST /app/enfants` | Inscription : enfant, tuteur, vaccins déjà faits, première pesée, message de bienvenue. `consentement: true` obligatoire (accord de la mère après le vocal de consentement), sinon 422 ; il remplit `guardians.consent_at` et se note au journal. Si l'enfant est déjà inscrit (prénom, date de naissance et téléphone concordent), son dossier est complété (`complete: true`) ; `doublon_de` / `pas_doublon_de` : choix de l'agent en cas de doute |
| `POST /app/enfants/{id}/vaccins` | Doses faites ce jour |
| `POST /app/enfants/doublons` `{"prenom", "naissance", "telephone"}` | Agent : dossiers qui ressemblent à l'enfant avant de l'inscrire (`sur` ou `doute`, numéro masqué) |
| `GET /app/doublons` | Agent : doutes à trancher dans son centre |
| `POST /app/doublons/{id}` `{"decision": "meme" \| "different"}` | Agent : même enfant (dossiers réunis) ou enfants différents |
| `POST /app/enfants/{id}/pesees` | Pesée (et taille) ; renvoie le z-score et le statut calculés par la base |
| `POST /app/enfants/{id}/presences` `{"date", "present"}` | Éducatrice : arrivée de l'enfant à la garderie, ou annulation d'un pointage |
| `POST /app/enfants/{id}/depistages` `{"age_mois", "resultat", "date", "reponses"}` | Éducatrice ou agent : dépistage à un âge clé (`ok`, `a_surveiller`, `a_orienter`) et réponses au questionnaire ; pas de vocal d'orientation automatique |
| `POST /app/enfants/{id}/signalements` `{"type", "note", "danger_vital"}` | Éducatrice : problème d'un enfant à la garderie ; urgence vitale : l'UNICEF (pilotage) est alerté |
| `PATCH /app/signalements/{id}` `{"action", "reponse"}` | Éducatrice : suite du signalement (`grave`, `secours`, `parents`, `reponse`, `clore`) |
| `POST /app/signalements/{id}/vu` | Pilotage : urgence vitale prise en charge par l'UNICEF |
| `PATCH /app/enfants/{id}/acte` | Acte de naissance obtenu ou non |
| `POST /app/alertes/{id}` `{"action": "prise_en_charge" \| "resolue"}` | L'agent (ou l'éducatrice) traite une alerte de la table `alerts` qui lui est destinée |
| `POST /app/enfants/{id}/specialiste` `{"age_mois", "vu_le", "note"}` | Agent : passage chez le spécialiste après un dépistage « à orienter » ; ferme l'alerte `referral` |
| `POST /app/demandes/{id}/traitee` | Agent du centre : question ou demande d'aide d'une famille traitée (journal « demande ») |
| `POST /app/hors-centre` `{"code", "motif"}` | Agent : enfant d'un autre centre, ou inscrit par une garderie, reçu en visite (code de la carte, 8 caractères au moins ; motif `vaccination`, `pesee`, `consultation`, `autre`) ; ouvre le carnet 12 heures, noté au journal |
| `POST /app/enfants/{id}/transfert` | Agent, avec un accès hors centre ouvert : le suivi de l'enfant passe dans son centre (journal « transfert ») ; enfant sans centre (garderie) : rattachement, `rattachement: true` |
| `POST /app/enfants/{id}/reimpression` | Agent ou éducatrice : carte imprimée (journal « reimpression ») |
| `POST /app/enfants/{id}/recapitulatif` | Agent : récapitulatif à 6 ans imprimé (journal « recapitulatif ») |
| `POST /app/enfants/{id}/lien-famille` | Agent : lien de l'espace famille (30 jours, remplace le précédent), envoyé sur WhatsApp si la fenêtre de 24 h est ouverte ; sinon `raison` et le texte à envoyer depuis le téléphone de l'agent |
| `GET /famille/{jeton}` | Espace famille, lu par la page publique de l'application : prénom, vaccins faits, mesures. 404 pour un lien expiré ou remplacé. La famille qui écrit « carnet » au numéro du projet reçoit un lien par enfant |
| `POST /connexion/mot-de-passe-change` `{"utilisateur"}` | Mot de passe provisoire remplacé : appelé par `/api/mot-de-passe` de l'application (journal « mot_de_passe ») |
| `POST /app/enfants/{id}/consultation` | Le dossier a été ouvert : noté dans le journal des actions (une fois toutes les 10 minutes) |
| `POST /app/messages/{id}/ecoute` | Vocal écouté dans le téléphone simulé (simulation seulement) |
| `GET /app/annonces/cible?zone_id=&age_min_mois=&age_max_mois=` | Pilotage : familles qu'atteindrait l'annonce (calcul du serveur), seuils et annonces de la semaine |
| `GET /app/annonces` | Pilotage : journal des annonces (qui a enregistré, qui a validé, quand, combien de familles, écoutes) |
| `POST /app/annonces` `{"modele", "zone_id", "age_min_mois", "age_max_mois"}` | Pilotage : brouillon d'annonce (20 familles au moins, message « Annonce » sans prénom ni centre) |
| `POST /app/annonces/enregistrement` `{"audio", "zone_id", "age_min_mois", "age_max_mois"}` | Pilotage : brouillon d'annonce enregistrée au micro (base64, WebM/Opus ou MP4/AAC, 2 minutes au plus), convertie en OGG/Opus mono 48 kHz |
| `GET /app/annonces/{id}/audio` | Pilotage : le vocal d'une annonce enregistrée, pour l'écouter avant de valider |
| `POST /app/annonces/{id}/valider` | Pilotage : une autre personne valide, l'annonce part (une fois par famille ; 2 par semaine au plus) |
| `POST /app/annonces/{id}/annuler` | Pilotage : brouillon annulé |
| `POST /connexion/verifier` `{"email", "ip"}` | Connexion bloquée ? (5 échecs par e-mail en 15 min, 20 par IP) ; appelé par `/api/connexion` de l'application |
| `POST /connexion/resultat` `{"email", "ip", "reussi"}` | Note un essai de connexion |
| `POST /connexion/code-email` `{"utilisateur", "session_id"}` | Code 2FA à 6 chiffres envoyé à l'adresse du profil (10 min, 60 s entre deux envois) ; appelé par `/api/code-email` |
| `POST /connexion/code-email/verifier` `{"utilisateur", "session_id", "code"}` | Vérifie le code e-mail et marque la session Supabase comme vérifiée (12 h) |
| `POST /connexion/mot-de-passe-oublie` `{"email", "ip"}` | « Mot de passe oublié ? » : code à 6 chiffres envoyé si un compte actif existe (15 min ; 1 par minute, 5 par heure pour un compte, 20 demandes par heure pour une IP) ; même réponse sinon. Appelé par `/api/mot-de-passe-oublie` |
| `POST /connexion/mot-de-passe-oublie/changer` `{"email", "code", "mot_de_passe", "ip"}` | Vérifie le code (5 essais), change le mot de passe dans Supabase Auth (clé d'administration), lève un mot de passe provisoire, débloque la connexion et l'écrit au journal (« mot_de_passe », `oublie`) |

### Structures et comptes (pilotage)

| Route | Rôle |
|---|---|
| `GET /admin/districts` | Tous les districts (pilotage global) |
| `POST /admin/districts` | Pilotage : nouveau district `nom`, `region` |
| `POST /admin/zones` | Nouvelle zone : `nom`, `commune` (facultatif), `district_id` (étiquette géographique) |
| `GET /admin/structures` | Zones, hôpitaux, centres de santé et garderies, avec leur nombre de comptes et d'enfants |
| `POST /admin/structures` | Nouvelle structure : `type` (`hopital`, `centre`, `garderie`), `nom`, `zone_id`, `centre_id` (garderie) |
| `GET /admin/comptes` | Tous les comptes (pilotage global) |
| `POST /admin/comptes` | Nouveau compte : `nom`, `email`, `role` (`agent`, `educatrice` avec `structure_id` ; `pilotage` sans structure) ; renvoie le mot de passe provisoire, une seule fois, et l'état de l'invitation par e-mail (`envoyee`, `non_configuree`, `echec`) |
| `PATCH /admin/comptes/{id}` | `{"actif": false}` désactive le compte (plus de connexion, plus de lecture), `true` le réactive |
| `POST /admin/comptes/{id}/mot-de-passe` | Nouveau mot de passe provisoire |
| `POST /admin/comptes/{id}/supprimer` | Supprime définitivement un compte d'agent ou d'éducatrice (base et Supabase Auth, dans une même transaction) ; pas son propre compte |

Ces routes créent les comptes dans Supabase Auth avec `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`, qui ne vivent que sur le serveur du backend. Dans l'application, seul le rôle pilotage peut les appeler. Exécuter d'abord `sql/07_comptes_structures.sql`.

Les routes `/app` servent l'application (`apps/frontend`), qui les appelle par sa route serveur `/api/backend`. Les routes `/app`, `/admin` et `/simulation` exigent l'en-tête `Authorization: Bearer <ADMIN_TOKEN>`. La documentation interactive est sur `/docs`.

**Contrôles d'accès (audit du 3 décembre, `docs/audit_securite_3dec.md`)** : le relais transmet l'utilisateur connecté (`x-devi-utilisateur`) ; chaque route `/app/enfants/{id}/…` vérifie qu'il agit sur un enfant de son centre (agent) ou de sa garderie (éducatrice) ; vaccins et acte de naissance : agent seulement. `/admin/demo/…`, `/simulation/reponse` et `/simulation/retour` : agent du centre de l'enfant, et seulement si la démo est active (`parametres.demo_active`). `/admin/zones|structures|comptes` et `/app/annonces` : pilotage global, revérifié dans la base. Le webhook WhatsApp exige toujours `WHATSAPP_APP_SECRET` (signature de Meta), même en simulation.

## Brancher WhatsApp (mode live)

1. Sur developers.facebook.com, créer une app « Business » et ajouter le produit WhatsApp. Le numéro de test fourni suffit pour la démo : ajouter les téléphones de l'équipe comme destinataires autorisés.
2. Récupérer le jeton, l'identifiant du numéro (`Phone number ID`) et la clé secrète de l'app (`App secret`).
3. Exposer le backend en HTTPS (`cloudflared tunnel --url http://localhost:8000`, ou un hébergement), puis déclarer `https://…/webhook/whatsapp` comme URL de webhook avec `WHATSAPP_VERIFY_TOKEN`, et s'abonner au champ `messages`.

Ces clés restent dans le `.env` du serveur : jamais dans l'application ni dans git.

## Tests

```bash
uv run pytest                                   # tests unitaires
docker run -d --name devi-pg -e POSTGRES_PASSWORD=test -p 54329:5432 postgres:16
TEST_DATABASE_URL=postgresql://postgres:test@localhost:54329/postgres uv run pytest   # + circuit complet
```

## Points de vigilance

- `sql/05b_whatsapp.sql`, `sql/06b_demo_envoi.sql`, `sql/07b_app.sql` et `sql/27` à `sql/37` sont à appliquer avec les scripts de la base (`scripts/`, `sql/README.md`).
- `demo_fast_forward` crée des messages simulés, déjà « envoyés » : rien ne part sur WhatsApp. Pour la démo, utiliser `demo_envoyer` (ou `POST /admin/demo/...`).
- `messages.audio_url` reçoit le vrai chemin `.ogg` au moment de l'envoi, à la place du chemin `.mp3` calculé par la base.
- Les tables sont sous RLS depuis le 2 décembre (`sql/06_securite_roles.sql`, `sql/10_garderie.sql`) : l'application ne lit que les lignes de son rôle ; toutes ses écritures passent par le backend.
- Une réponse « 2 » à `MISSED_3` crée l'alerte `reply_unavailable` (`sql/04_rules.sql`) ; elle se ferme quand le vaccin du même contact est fait ou quand l'agent la résout.
