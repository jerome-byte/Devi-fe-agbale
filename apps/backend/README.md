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
```

Déploiement sur Render et branchement de WhatsApp : `apps/docs/`.

## Modes

| `WHATSAPP_MODE` | Effet |
|---|---|
| `simulation` (par défaut) | Aucun appel à Meta. Les messages passent à `sent` avec `is_simulated = true`. Pour répéter la démo sans compte WhatsApp. |
| `live` | Envoi réel. Il faut `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET` et `WHATSAPP_VERIFY_TOKEN`. |

**`DESTINATAIRES_AUTORISES`** : avec le vrai WhatsApp (`WHATSAPP_MODE=live`), seuls ces numéros reçoivent des messages. Les 300 enfants du seed ont de faux numéros : en démo, mettre ici uniquement les téléphones de l'équipe. En simulation, la liste est ignorée : tous les messages sont « envoyés » et s'affichent dans le téléphone simulé de l'application.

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
| `POST /simulation/reponse` `{"telephone": "...", "cle": 2}` | Simule la maman qui touche « 2 » (mode simulation) ; `cle: 0` : elle ne veut plus d'annonces |
| `POST /app/enfants` | Inscription : enfant, tuteur, vaccins déjà faits, première pesée, message de bienvenue. Si l'enfant est déjà inscrit (prénom, date de naissance et téléphone concordent), son dossier est complété (`complete: true`) ; `doublon_de` / `pas_doublon_de` : choix de l'agent en cas de doute |
| `POST /app/enfants/{id}/vaccins` | Doses faites ce jour |
| `POST /app/enfants/doublons` `{"prenom", "naissance", "telephone"}` | Agent : dossiers qui ressemblent à l'enfant avant de l'inscrire (`sur` ou `doute`, numéro masqué) |
| `GET /app/doublons` | Agent : doutes à trancher dans son centre |
| `POST /app/doublons/{id}` `{"decision": "meme" \| "different"}` | Agent : même enfant (dossiers réunis) ou enfants différents |
| `POST /app/enfants/{id}/pesees` | Pesée (et taille) ; renvoie le z-score et le statut calculés par la base |
| `PATCH /app/enfants/{id}/acte` | Acte de naissance obtenu ou non |
| `POST /app/relais/{alerte_id}` `{"action": "visite_faite" \| "injoignable", "note"}` | Mère relais : visite d'une famille de son quartier (journal du dossier) |
| `POST /app/alertes/{id}` `{"action": "prise_en_charge" \| "resolue"}` | L'agent (ou l'éducatrice) traite une alerte de la table `alerts` qui lui est destinée |
| `POST /app/enfants/{id}/specialiste` `{"age_mois", "vu_le", "note"}` | Agent : passage chez le spécialiste après un dépistage « à orienter » ; ferme l'alerte `referral` |
| `POST /app/enfants/{id}/consultation` | Le dossier a été ouvert : noté dans le journal des actions (une fois toutes les 10 minutes) |
| `POST /app/messages/{id}/ecoute` | Vocal écouté dans le téléphone simulé (simulation seulement) |
| `GET /app/annonces/cible?zone_id=` | Pilotage : familles qu'atteindrait l'annonce (calcul du serveur), seuils et annonces de la semaine |
| `GET /app/annonces` | Pilotage : journal des annonces (qui a enregistré, qui a validé, quand, combien de familles, écoutes) |
| `POST /app/annonces` `{"modele", "zone_id"}` | Pilotage : brouillon d'annonce (20 familles au moins, message « Annonce » sans prénom ni centre) |
| `POST /app/annonces/{id}/valider` | Pilotage : une autre personne valide, l'annonce part (une fois par famille ; 2 par semaine au plus) |
| `POST /app/annonces/{id}/annuler` | Pilotage : brouillon annulé |
| `POST /connexion/verifier` `{"email", "ip"}` | Connexion bloquée ? (5 échecs par e-mail en 15 min, 20 par IP) ; appelé par `/api/connexion` de l'application |
| `POST /connexion/resultat` `{"email", "ip", "reussi"}` | Note un essai de connexion |

### Structures et comptes (pilotage)

| Route | Rôle |
|---|---|
| `GET /admin/districts` | Districts (le sien pour le pilotage, tous pour l'administrateur) |
| `POST /admin/districts` | Administrateur : nouveau district `nom`, `region` |
| `POST /admin/zones` | Nouvelle zone : `nom`, `commune` (facultatif) ; `district_id` pour l'administrateur (le pilotage : son district) |
| `GET /admin/structures` | Zones, hôpitaux, centres de santé et garderies, avec leur nombre de comptes et d'enfants |
| `POST /admin/structures` | Nouvelle structure : `type` (`hopital`, `centre`, `garderie`), `nom`, `zone_id`, `centre_id` (garderie) |
| `GET /admin/comptes` | Comptes des agents et des éducatrices du district (l'administrateur : tous les comptes) |
| `POST /admin/comptes` | Nouveau compte : `nom`, `email`, `role` (`agent`, `educatrice` avec `structure_id` ; `relais` avec `zone_id` ; administrateur seulement : `pilotage` avec `district_id`, `admin`) ; renvoie le mot de passe provisoire, une seule fois |
| `PATCH /admin/comptes/{id}` | `{"actif": false}` désactive le compte (plus de connexion, plus de lecture), `true` le réactive |
| `POST /admin/comptes/{id}/mot-de-passe` | Nouveau mot de passe provisoire |

Ces routes créent les comptes dans Supabase Auth avec `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`, qui ne vivent que sur le serveur du backend. Dans l'application, seul le rôle pilotage peut les appeler. Exécuter d'abord `sql/07_comptes_structures.sql`.

Les routes `/app` servent l'application (`apps/frontend`), qui les appelle par sa route serveur `/api/backend`. Les routes `/app`, `/admin` et `/simulation` exigent l'en-tête `Authorization: Bearer <ADMIN_TOKEN>`. La documentation interactive est sur `/docs`.

**Contrôles d'accès (audit du 3 décembre, `docs/audit_securite_3dec.md`)** : le relais transmet l'utilisateur connecté (`x-devi-utilisateur`) ; chaque route `/app/enfants/{id}/…` vérifie qu'il agit sur un enfant de son centre (agent) ou de sa garderie (éducatrice) ; vaccins et acte de naissance : agent seulement. `/admin/demo/…` et `/simulation/reponse` : agent du centre de l'enfant, et seulement si la démo est active (`parametres.demo_active`). `/admin/zones|structures|comptes` et `/app/annonces` : pilotage ou administrateur, revérifié dans la base. Le webhook WhatsApp exige toujours `WHATSAPP_APP_SECRET` (signature de Meta), même en simulation.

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

- `sql/05_whatsapp.sql`, `sql/06_demo_envoi.sql` et `sql/07_app.sql` sont à appliquer après ceux de Cherif (`scripts/`, `npm run db:sql`).
- `demo_fast_forward` crée des messages simulés, déjà « envoyés » : rien ne part sur WhatsApp. Pour la démo, utiliser `demo_envoyer` (ou `POST /admin/demo/...`).
- `MISSED_3` est créé avec le canal `voice` : le backend l'envoie quand même sur WhatsApp, mais le canal doit être `whatsapp` pour le prototype.
- La colonne `audio_url` reçoit le vrai chemin `.ogg` au moment de l'envoi, à la place du chemin `.mp3` calculé par la base.
- L'alerte agent après une réponse « 2 » n'existe pas encore (pas de type d'alerte prévu) : à ajouter côté base, par exemple avec un déclencheur sur `response_key = 2`.
- Les tables restent sans RLS. L'application n'écrit plus avec la clé publique : toutes ses écritures passent par le backend. Cherif peut donc activer la RLS avec des droits en lecture seule pour `anon`.
- Le seed n'a pas de centre Sylvanus Olympio : l'inscription dans ce centre renvoie une erreur tant qu'il n'est pas dans `health_centers`.
