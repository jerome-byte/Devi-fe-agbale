# Frontend ɖevi ƒe agbalẽ

Application web (Next.js 16, installable en PWA) du prototype : espace agent de santé, espace garderie, tableau de bord de pilotage et téléphone WhatsApp simulé pour écouter les vocaux en éwé.

## Lancer en local

```bash
cd apps/frontend
cp .env.example .env.local   # puis renseigner les clés Supabase
npm install
npm run dev        # http://localhost:3000
```

L'application fonctionne uniquement avec Supabase : sans `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY`, elle affiche un écran « Configuration manquante ».

`npm run dev` et `npm run build` lancent d'abord `scripts/sync-voix.mjs`, qui copie depuis la racine du dépôt :

- les audios `.ogg` de `voix/audio/messages/` vers `public/voix/` (dossier ignoré par git) ;
- `voix/audio/messages/index_messages.json` vers `src/data/` ;
- `donnees_sante/calendrier_pev.csv`, converti en `src/data/calendrier_pev.json` ;
- `donnees_sante/oms_poids_age_*.csv`, `oms_taille_age_*.csv`, `oms_imc_age_*.csv` et
  `oms_poids_taille_*.csv`, convertis en `src/data/oms_*.json`.

Si Jérôme régénère les audios ou si Gerson met à jour le calendrier, il suffit de relancer `npm run sync`.

## Les pages

| Route | Pour qui | Ce qu'on y fait |
|---|---|---|
| `/` | Jury, public | Présentation du projet, vocaux à écouter |
| `/connexion` | Tous | Choix de l'espace (agent, éducatrice, pilotage), puis e-mail et mot de passe ; changement du mot de passe provisoire au premier accès ; double authentification (QR code d'une application d'authentification, ou code par e-mail) ; connexion bloquée 15 minutes après 5 essais ratés ; « Mot de passe oublié ? » : code à 6 chiffres par e-mail, puis nouveau mot de passe |
| `/agent` | Agent | Liste priorisée : à appeler, vaccins du jour, 7 jours, réponses 1 / 2 |
| `/inscription` | Agent, éducatrice | Inscription en 3 écrans (7 centres et leurs quartiers), QR, calendrier ; « Accord de la mère » obligatoire (vocal de consentement en éwé, texte, case à cocher) ; l'agent voit les dossiers qui ressemblent (anti-doublon) ; la famille reçoit la bienvenue puis le carnet en PDF sur WhatsApp |
| `/scan` | Agent, éducatrice | Scan caméra (html5-qrcode), saisie du code, cartes de démo ; « Carte perdue » (recherche par téléphone) ; enfant d'un autre centre ou inscrit par une garderie : accès de 12 heures avec un motif, puis transfert ou « Rattacher à mon centre » depuis son carnet |
| `/enfant/[id]` | Agent, éducatrice | Carnet. Agent : vaccin prérempli, pesée, quatre courbes OMS, dépistages et spécialiste, alertes, demandes des mères, historique (journal), espace famille, avance rapide, téléphone simulé. Éducatrice : pesée du mois (sans courbe ni statut de croissance), dépistages, « Appeler les parents », « Signaler un problème » ; jamais les vaccins ni l'acte de naissance |
| `/carte/[id]` | Agent, éducatrice | Carte QR recto verso, à imprimer (réimpression notée au journal) |
| `/recapitulatif/[id]` | Agent | Récapitulatif à 6 ans à imprimer (à partir de 5 ans) |
| `/enfants` | Agent, éducatrice | Recherche et filtres |
| `/garderie` | Éducatrice | Arrivées du jour, pesées, dépistages, numéro des parents, problèmes signalés |
| `/pilotage` | Pilotage | Couverture, abandons, actes manquants, carte des zones, dépistages, écoute, export CSV (données anonymes) ; carte « Alertes graves » (urgences vitales des garderies : seule exception nominative) |
| `/pilotage/annonces` | Pilotage | Annonces vocales : modèle du catalogue ou vocal enregistré au micro ; ciblage par zone et âge (20 familles au moins), validation par une deuxième personne, journal et écoutes |
| `/pilotage/structures`, `/pilotage/comptes` | Pilotage global | Structures, zones, districts et comptes (création, désactivation, nouveau mot de passe provisoire, suppression d'un compte d'agent ou d'éducatrice) |
| `/messages` | Agent | Journal des messages avec lecteur audio, retours des mères (le pilotage n'y a pas accès) |
| `/famille/[jeton]` | Famille (lien WhatsApp) | Espace famille : prénom, vaccins, mesures ; lien de 30 jours |
| `/confidentialite`, `/conditions`, `/suppression-donnees` | Public | Pages légales demandées par Meta ; formulaire de demande de suppression des données (`sql/36_demandes_suppression.sql`) |
| `/credits` | Public | Crédits des photos |

Le bouton « Parcours de démo » (barre latérale ou en haut sur mobile) ouvre les 5 étapes de la démo, chacune avec le bon compte.

## Organisation du code

```
src/
├── app/                 pages (App Router), groupe (app) = écrans connectés
│   └── api/             routes serveur : backend (relais vers FastAPI), connexion, code-email, mot-de-passe, mot-de-passe-oublie
├── components/          interface : coquille, carnet, téléphone WhatsApp, lecteur audio, courbe OMS
├── data/                fichiers générés par sync-voix (ne pas modifier à la main)
└── lib/
    ├── base.ts          lecture dans Supabase et écritures par le backend
    ├── pev.ts           calendrier vaccinal et statut de chaque rendez-vous
    ├── depistage.ts     questionnaires de dépistage validés par Gerson (9, 18, 24, 36, 48 mois)
    ├── doublons.ts      anti-doublon à l'inscription
    ├── annonces.ts      annonces vocales du pilotage
    ├── lecture-oms.ts   lecture des courbes OMS (position, interprétation)
    ├── oms.ts           quatre courbes OMS (LMS), seuils et stagnation de regles_croissance.md
    ├── regles.ts        alertes lues dans la base et rappels d'agenda
    ├── voix.ts          choix de l'audio selon message, prénom et centre ; vocaux qui ont des boutons de retour (`AVEC_RETOUR`, même liste que le backend)
    ├── indicateurs.ts   chiffres du tableau de bord
    ├── pilotage.ts, administration.ts  pilotage : tableau de bord, structures et comptes
    ├── seed.ts          quartiers proposés à l'inscription
    └── store.ts         état de l'application (zustand), relu depuis Supabase
```

## Données

Les données viennent des tables de Cherif dans Supabase, relues toutes les 15 secondes :

- **lecture** directe dans Supabase avec la clé publique (`lib/base.ts`) : la RLS ne renvoie que
  les enfants du centre de l'agent ou de la garderie de l'éducatrice ; les 7 centres ont leurs
  audios, un centre créé par le pilotage s'affiche sans audio (jamais celui d'un autre centre) ;
- **écriture** par le backend FastAPI, via la route serveur `app/api/backend/[...chemin]/route.ts` qui vérifie le rôle, transmet l'utilisateur connecté et ajoute le jeton `BACKEND_TOKEN` : inscription, vaccins, pesées, acte de naissance, présences, dépistages, signalements, alertes, annonces, comptes, boutons de démo, réponses du téléphone simulé (« 1 » / « 2 », boutons de retour, « 0 ») ;
- les boutons de démo (J-2, veille, jour J, manqué) envoient de **vrais** messages WhatsApp aux numéros autorisés par le backend ; ils ne servent qu'à l'agent, sur les enfants de son centre, et seulement si la démo est active (`parametres.demo_active`) ;
- le téléphone simulé montre les mêmes boutons que le vrai WhatsApp : « 1 » / « 2 » sous `manque_3j`, « J'ai compris / J'ai une question / J'ai besoin d'aide » sous les vocaux de `AVEC_RETOUR`, rien sous la bienvenue (qui montre la carte de suivi) ;
- restent dans le navigateur : le nom de famille (la base ne le stocke pas encore).

À l'inscription d'un enfant de plus de 14 jours, l'agent coche les vaccins déjà faits d'après le carnet papier. Sans cela, l'enfant apparaîtrait en retard et recevrait des relances par erreur.

Les calculs de référence (dates, z-scores, alertes) sont ceux de la base. `lib/oms.ts` et `lib/regles.ts` appliquent les mêmes règles (`donnees_sante/regles_croissance.md`) pour l'affichage.

Déploiement : `apps/docs/`.

## Crédits

Photos sous licence Creative Commons, listées sur la page `/credits`.
