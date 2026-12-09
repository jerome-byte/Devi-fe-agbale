# 2. Obtenir l'API WhatsApp de Meta

On utilise l'API WhatsApp Cloud de Meta avec le **numéro de test** que Meta fournit gratuitement. Il suffit pour la démo : il écrit jusqu'à 5 numéros déclarés à l'avance.

Durée : 45 minutes environ, sans compter une éventuelle vérification du compte Facebook.

Il faut :

- un compte Facebook personnel (celui qui crée l'app en devient administrateur) ;
- les téléphones de l'équipe, avec WhatsApp installé ;
- le backend déjà en ligne sur Render (guide 1).

Les libellés ci-dessous sont ceux de l'interface en anglais. Meta change souvent l'emplacement des menus ; les noms des pages restent en général les mêmes.

## Ce qu'il faut savoir avant de commencer

**La règle des 24 heures.** WhatsApp n'accepte un message libre (audio, boutons) que si le destinataire a écrit au numéro du projet dans les 24 heures précédentes. En dehors de cette fenêtre, seuls les modèles validés par Meta passent, et nos vocaux n'en sont pas. Pour la démo, chaque téléphone de l'équipe envoie donc « Bonjour » au numéro de test le jour même (étape 6). Sinon, l'envoi échoue avec l'erreur 131047.

**Le numéro de test.** C'est un numéro américain créé par Meta. Les familles verront ce numéro, pas un numéro togolais. Pour un vrai déploiement, il faudra un numéro à soi et des modèles validés (voir la fin du guide).

## Étape 1 : compte développeur

1. Aller sur developers.facebook.com et se connecter avec Facebook.
2. Cliquer sur **Get Started** et suivre l'inscription : accepter les conditions, confirmer le numéro de téléphone et l'adresse e-mail.

## Étape 2 : créer l'application

1. **My Apps > Create App**.
2. Nom de l'app : `devi-fe-agbale`. Adresse de contact : une adresse de l'équipe.
3. Cas d'usage : **Connect with customers through WhatsApp**. Si cette option n'apparaît pas, choisir **Other**, puis le type **Business**.
4. Portefeuille d'entreprise (Business portfolio) : en créer un au nom du projet si aucun n'existe.
5. Valider avec **Create app**. Meta peut redemander le mot de passe Facebook.

## Étape 3 : récupérer le numéro de test et ses identifiants

1. Dans le menu de gauche de l'app : **WhatsApp > API Setup**.
2. Meta a créé un numéro de test (champ **From**). Noter :
   - **Phone number ID** : il ira dans `WHATSAPP_PHONE_NUMBER_ID` ;
   - **WhatsApp Business Account ID** : utile pour l'étape 5.
3. Le bouton **Generate access token** donne un jeton valable 24 heures. Il sert seulement au test de l'étape 4 ; le jeton définitif vient à l'étape 5.

## Étape 4 : déclarer les téléphones de l'équipe

1. Toujours dans **API Setup**, champ **To** : **Manage phone number list**.
2. Ajouter chaque numéro au format international (`+228 90 11 22 33`). Maximum 5.
3. Chaque personne reçoit un code sur WhatsApp et le saisit dans la fenêtre.
4. Envoyer le message de test : choisir un numéro dans **To**, puis **Send message**. Le téléphone reçoit le modèle `hello_world`.

Si `hello_world` n'arrive pas, inutile d'aller plus loin : vérifier le numéro saisi et que WhatsApp est bien installé sur ce téléphone.

## Étape 5 : jeton permanent (utilisateur système)

Le jeton de l'étape 3 expire au bout de 24 heures. Le backend a besoin d'un jeton qui n'expire pas.

1. Aller sur business.facebook.com/settings (paramètres du portefeuille d'entreprise choisi à l'étape 2).
2. **Users > System users > Add**. Nom : `devi-backend`. Rôle : **Admin**.
3. Sélectionner `devi-backend`, puis **Assign assets** :
   - **Apps** : l'app `devi-fe-agbale`, avec **Full control** ;
   - **WhatsApp accounts** : le compte WhatsApp de test, avec **Full control**.
4. Cliquer sur **Generate new token** :
   - App : `devi-fe-agbale` ;
   - Expiration : **Never** ;
   - Permissions : `whatsapp_business_messaging` et `whatsapp_business_management`.
5. Copier le jeton tout de suite : Meta ne l'affiche qu'une fois. Il ira dans `WHATSAPP_TOKEN`.

## Étape 6 : ouvrir la fenêtre de 24 heures

Depuis chaque téléphone déclaré à l'étape 4, envoyer un message quelconque (« Bonjour ») au numéro de test. À refaire chaque jour de répétition et le jour de la démo, moins de 24 heures avant.

## Étape 7 : clé secrète et jeton de vérification

1. Dans l'app Meta : **App settings > Basic**. Champ **App secret** : cliquer sur **Show** et copier. Il ira dans `WHATSAPP_APP_SECRET`. Le backend s'en sert pour vérifier que les appels au webhook viennent bien de Meta.
2. Inventer un jeton de vérification, par exemple avec `openssl rand -hex 16`. Il ira dans `WHATSAPP_VERIFY_TOKEN` et dans le formulaire de l'étape 9.

## Étape 8 : passer le backend en mode réel

Sur Render, service `devi-backend`, onglet **Environment** :

| Clé | Valeur |
|---|---|
| `WHATSAPP_MODE` | `live` |
| `WHATSAPP_TOKEN` | jeton de l'étape 5 |
| `WHATSAPP_PHONE_NUMBER_ID` | identifiant de l'étape 3 |
| `WHATSAPP_APP_SECRET` | clé de l'étape 7 |
| `WHATSAPP_VERIFY_TOKEN` | jeton de l'étape 7 |
| `DESTINATAIRES_AUTORISES` | les numéros de l'étape 4, en chiffres (`22890112233,22891445566`) |

Enregistrer : Render redémarre le service. En mode `live`, il refuse de démarrer s'il manque une de ces variables. Le message d'erreur est dans **Logs**.

```bash
curl https://devi-backend-5r52.onrender.com/sante
# {"ok":true,"mode":"live"}
```

## Étape 9 : brancher le webhook

Le webhook permet à Meta de prévenir le backend quand une maman touche « 1 » ou « 2 », et quand un vocal est distribué ou écouté.

1. Réveiller le backend : ouvrir `https://devi-backend-5r52.onrender.com/sante` et attendre la réponse.
2. Dans l'app Meta : **WhatsApp > Configuration**, section **Webhook**, **Edit**.
3. **Callback URL** : `https://devi-backend-5r52.onrender.com/webhook/whatsapp`
4. **Verify token** : le jeton de l'étape 7.
5. **Verify and save**. Meta appelle le backend, qui renvoie le code attendu. En cas d'échec, voir le tableau plus bas.
6. Juste en dessous, **Webhook fields > Manage** : cocher **messages**, puis **Done**.

## Étape 10 : passer l'app en mode Live

En mode développement, Meta n'envoie pas toujours les webhooks des vrais messages. Pour être tranquille le jour de la démo, passer l'app en mode Live.

1. Déployer le frontend (guide 3) : il contient la page `/confidentialite`.
2. **App settings > Basic** :
   - **Privacy Policy URL** : `https://<adresse-vercel>/confidentialite` ;
   - **Terms of Service URL** : `https://<adresse-vercel>/conditions` ;
   - **User data deletion** : `https://<adresse-vercel>/suppression-donnees` (formulaire ; `sql/36_demandes_suppression.sql` doit être passé) ;
   - **Category** : `Health` ou `Education` ;
   - **App icon** : le logo du projet (1024 × 1024).
3. **Save changes**.
4. En haut de la page de l'app, basculer **App Mode** de **Development** à **Live**.

Le numéro de test reste limité aux 5 numéros déclarés, même en mode Live.

## Étape 11 : essai complet

1. Dans l'application (ou avec `curl`), inscrire un enfant fictif avec un des 10 prénoms enregistrés (Ama, Kosi, Yao...), dans un des 7 centres, avec le numéro d'un téléphone de l'équipe. Le message de bienvenue arrive dans la minute, sans boutons, suivi du carnet en PDF (`carnet-<code>.pdf`). Aucun autre vocal le même jour (`sql/37_silence_inscription.sql`).
2. Dans son carnet, bloc **Avance rapide**, cliquer sur **Veille** : le rappel arrive, avec le prénom et le centre.
3. Cliquer sur **Manqué +3 j** : le vocal arrive, suivi des boutons « 1 » et « 2 ».
4. Toucher « 2 » sur le téléphone : le vocal `reponse_empechement` arrive en quelques secondes.
5. Vérifier dans la base :

```bash
curl -H "Authorization: Bearer <ADMIN_TOKEN>" "https://devi-backend-5r52.onrender.com/admin/messages?limite=10"
```

La relance `MISSED_3` doit avoir `response_key: 2`.

Entre deux répétitions, remettre l'enfant à zéro (sinon les mêmes rappels ne repartent pas) :

```bash
curl -X POST -H "Authorization: Bearer <ADMIN_TOKEN>" https://devi-backend-5r52.onrender.com/admin/demo/<id_enfant>/reset
```

## En cas de problème

| Erreur (colonne `error` du message, ou Logs Render) | Que faire |
|---|---|
| `fenêtre de 24 h fermée (131047)` | Le téléphone doit d'abord écrire au numéro de test (étape 6) |
| `Recipient phone number not in allowed list` (131030) | Déclarer le numéro (étape 4) |
| `Error validating access token` ou code 190 | Jeton temporaire expiré : utiliser le jeton de l'étape 5 |
| « Verify and save » échoue | Backend endormi (étape 9.1), adresse mal recopiée, ou `WHATSAPP_VERIFY_TOKEN` différent |
| Les réponses « 1 » / « 2 » n'arrivent pas | Champ `messages` non coché (étape 9.6), ou app restée en mode Development (étape 10) |
| `signature invalide` dans les Logs | `WHATSAPP_APP_SECRET` ne correspond pas à l'app |
| Message en `failed` sans erreur Meta | Audio introuvable pour ce prénom ou ce centre : voir la colonne `error` |

## Modèle d'invitation (fenêtre de 24 heures)

Hors de la fenêtre de 24 heures, WhatsApp n'accepte que des modèles approuvés, et un modèle ne peut pas contenir d'audio. Le backend envoie donc un modèle texte court ; quand la maman touche son bouton, la fenêtre s'ouvre et le vocal part (détail dans `apps/backend/README.md`).

L'approbation prend de quelques minutes à plusieurs jours : la demander dès que le compte est créé.

1. **WhatsApp Manager > Message templates > Create template**.
2. Catégorie : **Utility**. Nom : `vocal_en_attente`. Langue : **French**.
3. Corps du message, sans variable :
   > Bonjour, votre centre de santé vous a laissé un message vocal au sujet de votre enfant. Touchez « Écouter » pour le recevoir.
4. Bouton : **Quick reply**, texte `Écouter`.
5. **Submit**. Le statut passe à **Active** une fois approuvé.
6. Sur Render : `WHATSAPP_MODELE_INVITATION=vocal_en_attente` et `WHATSAPP_MODELE_LANGUE=fr`.

Si Meta range le modèle en catégorie **Marketing**, le reformuler pour qu'il ne décrive que le service rendu, sans incitation, puis le soumettre à nouveau.

Chaque modèle envoyé est facturé par Meta (tarif « utility » pour le Togo). Le backend n'en envoie qu'un par numéro tant que la famille n'a pas répondu.

## Passer au vrai numéro

Le numéro de test ne convient pas à un vrai service : il est américain et limité à 5 destinataires.

1. Faire vérifier l'entreprise dans les paramètres du portefeuille (**Security Center > Business verification**, documents officiels). Sans vérification, l'envoi reste plafonné.
2. **WhatsApp > API Setup > Add phone number** : un numéro togolais qui n'est pas déjà utilisé dans l'application WhatsApp. Renseigner le nom affiché (display name), qui doit correspondre au projet ; Meta le valide séparément.
3. Valider le numéro par SMS ou appel, puis noter son **Phone number ID**.
4. Donner au système utilisateur `devi-backend` l'accès au compte WhatsApp qui porte ce numéro (étape 5), si ce n'est pas le même que celui du numéro de test.
5. Créer le modèle d'invitation sur ce compte (section précédente) : les modèles sont rattachés au compte WhatsApp, pas au numéro de test.
6. Sur Render :
   - `WHATSAPP_PHONE_NUMBER_ID` : le nouvel identifiant ;
   - `WHATSAPP_MODELE_INVITATION` : `vocal_en_attente` ;
   - `DESTINATAIRES_AUTORISES` : **garder les seuls numéros de l'équipe** pendant les essais.
7. Passer `sql/27_fenetre_whatsapp.sql` à `sql/29_relance_appel.sql` dans la base si ce n'est pas fait (`cd scripts && npm run db:whatsapp`).
8. Essai complet, sans écrire au numéro au préalable (fenêtre fermée) :
   1. inscrire un enfant avec un téléphone de l'équipe : le modèle d'invitation arrive, pas le vocal ;
   2. toucher **Écouter** : le vocal de bienvenue arrive dans les secondes qui suivent, puis le carnet en PDF ;
   3. **Manqué +3 j** : le vocal arrive directement (fenêtre ouverte), suivi des boutons « 1 » et « 2 » ;
   4. toucher « 1 », puis refaire l'essai et toucher « 2 » : `reponse_vient`, puis `reponse_empechement` arrivent ;
   5. `GET /admin/messages` : `invited_at` renseigné sur le message de bienvenue, `response_key` sur les relances.
9. Seulement après cet essai, ouvrir l'envoi à toutes les familles : `ENVOI_FAMILLES=true` sur Render.
   Garder dans `DESTINATAIRES_AUTORISES` les téléphones de l'équipe : ce sont les seuls numéros que
   les enfants de démonstration (seed, faux numéros) peuvent joindre ; une vraie maman reçoit sur son
   numéro sans y figurer. Mettre aussi `REGLES_INTERVALLE_S=3600` (sauf pg_cron) pour que les rappels
   partent chaque jour. Les messages automatiques partent de 8 h à 19 h (`ENVOI_HEURE_DEBUT`,
   `ENVOI_HEURE_FIN`) ; la bienvenue et les réponses aux boutons, à toute heure.

## Relance par appel WhatsApp

Un vocal resté sans écoute est relancé par un appel WhatsApp (fonctionnement : `apps/backend/README.md`). L'appel passe par WhatsApp : il ne joint pas une mère sans WhatsApp.

Conditions de Meta :
- le **vrai numéro togolais** (section précédente) : un numéro américain, comme le numéro de test, ne peut pas appeler ;
- une limite d'envoi d'au moins **2 000 destinataires par jour** : elle s'obtient après la vérification de l'entreprise et un historique d'envoi de bonne qualité (**WhatsApp Manager > Overview** affiche la limite actuelle) ;
- l'autorisation de chaque famille, que le backend demande tout seul quand elle écrit au numéro.

Mise en service :
1. **WhatsApp > Configuration**, section **Webhook**, **Webhook fields > Manage** : cocher **calls** en plus de **messages**.
2. Sur Render : `RELANCE_APPEL_DELAI_H=6` (par exemple), garder `DESTINATAIRES_AUTORISES` limité à l'équipe. Le service doit tourner en continu (offre `Starter`) : sur l'offre `Free`, il s'endort et les appels en cours sont coupés.
3. Activer les appels sur le numéro :

```bash
curl -X POST -H "Authorization: Bearer <ADMIN_TOKEN>" https://devi-backend.onrender.com/admin/appels/activer
```

   L'erreur 138015 veut dire que la limite d'envoi est encore sous 2 000.

Essai complet, avec un téléphone de l'équipe :
1. Écrire « Bonjour » au numéro du projet : la demande d'autorisation d'appel arrive dans les 5 minutes. L'accepter.
2. Inscrire un enfant fictif avec ce numéro : le vocal de bienvenue arrive. **Ne pas l'écouter.**
3. Lancer la relance sans attendre le délai :

```bash
curl -X POST -H "Authorization: Bearer <ADMIN_TOKEN>" "https://devi-backend.onrender.com/admin/relance?delai_h=0"
```

4. Le téléphone sonne (appel WhatsApp). Décrocher : le vocal de bienvenue est lu deux fois, puis l'appel se termine.
5. `GET /admin/messages?limite=5` : le message de bienvenue a `call_status: completed` et `status: listened`.

Si l'appel sonne mais reste muet après le décroché, voir les Logs Render : l'événement `ACCEPTED` doit apparaître, et le serveur doit pouvoir sortir en UDP.
