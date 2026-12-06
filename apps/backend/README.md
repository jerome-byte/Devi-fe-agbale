# Backend ɖevi ƒe agbalẽ (FastAPI)

Envoie sur WhatsApp les messages décidés par la base, et reçoit les réponses des familles.
C'est l'étape « Blaise » du circuit décrit dans `voix/README_voix.md` :

1. **La base décide** (Cherif) : `run_rules` écrit une ligne dans `messages`, statut `scheduled`.
2. **Le backend envoie** : il trouve le bon `.ogg` dans `index_messages.json` (selon le prénom et le centre), l'envoie, ajoute les boutons « 1 » / « 2 » pour `manque_3j`, puis passe la ligne à `sent`.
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
psql "$DATABASE_URL" -f sql/05_whatsapp.sql     # colonnes wa_message_id, error, attempts
psql "$DATABASE_URL" -f sql/06_demo_envoi.sql   # boutons de démo avec envoi réel
psql "$DATABASE_URL" -f sql/07_app.sql          # taille mesurée à la pesée (height_cm)
psql "$DATABASE_URL" -f sql/08_fenetre_whatsapp.sql   # fenêtre de 24 h (whatsapp_contacts, invited_at)
psql "$DATABASE_URL" -f sql/09_retours_familles.sql   # boutons de retour (feedback, family_requests)
psql "$DATABASE_URL" -f sql/10_relance_appel.sql      # relance par appel (autorisations, call_status)
```

`08` à `10` doivent être passés **avant** de déployer cette version du backend : l'envoi lit `whatsapp_contacts` et écrit `buttons_wa_id`, la relance lit les autorisations d'appel.

Déploiement sur Render et branchement de WhatsApp : `apps/docs/`.

## Modes

| `WHATSAPP_MODE` | Effet |
|---|---|
| `simulation` (par défaut) | Aucun appel à Meta. Les messages passent à `sent` avec `is_simulated = true`. Pour répéter la démo sans compte WhatsApp. |
| `live` | Envoi réel. Il faut `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET` et `WHATSAPP_VERIFY_TOKEN`. |

**`DESTINATAIRES_AUTORISES`** : seuls ces numéros reçoivent des messages. Les 300 enfants du seed ont de faux numéros : en démo, mettre ici uniquement les téléphones de l'équipe.

## Retours des familles

Après chaque vocal d'information destiné aux familles, le backend envoie trois boutons : « J'ai compris », « J'ai une question », « J'ai besoin d'aide ». Exceptions : `manque_3j` garde ses boutons « 1 » / « 2 », et `reponse_vient` / `reponse_empechement` (fin d'échange) n'en ont pas. Le corps du message à boutons est le texte éwé du vocal, prénom et centre remplis.

- Le vocal garde son identifiant dans `wa_message_id` (accusés « lu », « écouté ») ; le message à boutons a le sien dans `buttons_wa_id`.
- Le bouton touché est enregistré dans `messages.feedback`.
- « J'ai une question » et « J'ai besoin d'aide » créent une ligne `family_requests`, une seule par message et par type. L'application l'affiche à l'agent du centre de l'enfant, qui la marque traitée (`POST /app/demandes/{id}/traitee`).
- Le pilotage ne voit jamais ces demandes ni les retours, même dans son journal anonyme.

Seul un bouton compte : un mot tapé (« aide ») n'est pas pris pour un retour.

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
| `POST /simulation/reponse` `{"telephone": "...", "cle": 2}` | Simule la maman qui touche « 2 » (mode simulation) ; ouvre aussi la fenêtre de 24 h |
| `POST /simulation/retour` `{"telephone": "...", "retour": "aide"}` | Simule un bouton de retour : `compris`, `question` ou `aide` (mode simulation) |
| `POST /app/enfants` | Inscription : enfant, tuteur, vaccins déjà faits, première pesée, message de bienvenue |
| `POST /app/enfants/{id}/vaccins` | Doses faites ce jour |
| `POST /app/enfants/{id}/pesees` | Pesée (et taille) ; renvoie le z-score et le statut calculés par la base |
| `PATCH /app/enfants/{id}/acte` | Acte de naissance obtenu ou non |
| `POST /app/demandes/{id}/traitee` `{"par": "..."}` | Question ou demande d'aide traitée par l'agent |
| `POST /app/messages/{id}/ecoute` | Vocal écouté dans le téléphone simulé |

Les routes `/app` servent l'application (`apps/frontend`), qui les appelle par sa route serveur `/api/backend`. Les routes `/app`, `/admin` et `/simulation` exigent l'en-tête `Authorization: Bearer <ADMIN_TOKEN>`. La documentation interactive est sur `/docs`.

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

## À régler avec Cherif

- `sql/05_whatsapp.sql` à `sql/10_relance_appel.sql` sont à intégrer à ses scripts (`npm run db:init`). `09` redéfinit `demo_reset_envoi` pour effacer aussi les demandes.
- `family_requests` doit être fermée au pilotage quand la RLS par rôle sera posée : lecture réservée aux agents du centre de l'enfant (`children.center_id`).
- `demo_fast_forward` crée des messages simulés, déjà « envoyés » : rien ne part sur WhatsApp. Pour la démo, utiliser `demo_envoyer` (ou `POST /admin/demo/...`).
- `MISSED_3` est créé avec le canal `voice` : le backend l'envoie quand même sur WhatsApp, mais le canal doit être `whatsapp` pour le prototype.
- La colonne `audio_url` reçoit le vrai chemin `.ogg` au moment de l'envoi, à la place du chemin `.mp3` calculé par la base.
- L'alerte agent après une réponse « 2 » n'existe pas encore (pas de type d'alerte prévu) : à ajouter côté base, par exemple avec un déclencheur sur `response_key = 2`.
- Les tables restent sans RLS. L'application n'écrit plus avec la clé publique : toutes ses écritures passent par le backend. Cherif peut donc activer la RLS avec des droits en lecture seule pour `anon`.
- Le seed n'a pas de centre Sylvanus Olympio : l'inscription dans ce centre renvoie une erreur tant qu'il n'est pas dans `health_centers`.
