# Audit de sécurité — 3 décembre 2026

Cherif, sur une **copie de démonstration** de la base (Postgres 15 local, tous les scripts
`sql/01` à `15` rejoués, comptes de test agent, éducatrice, pilotage) et sur le code du dépôt.
Rien n'a été testé sur le projet Supabase en ligne.

## Failles trouvées et corrections

| # | Faille | Gravité | Correction | Où |
|---|---|---|---|---|
| 1 | Les cinq fonctions `security definer` du moteur (`run_rules`, `demo_fast_forward`, `demo_reset_child`, `ack_alert`, `resolve_alert`) ne vérifiaient pas l'appelant : une éducatrice effaçait les messages et alertes de n'importe quel enfant (reproduit). Rejouer le 04 après le 06 les rouvrait aux visiteurs non connectés (reproduit avec `anon`). | Haute | Chaque fonction vérifie le rôle et le centre ; le 04 retire lui-même le droit à `anon` ; démo coupable en production (`parametres.demo_active`). | `sql/04_rules.sql` |
| 2 | Routes de démo du backend (`/admin/demo/{enfant}/reset`, `/admin/demo/{enfant}/{étape}`) ouvertes à tous les rôles par le relais, sans contrôle de l'enfant : même effacement par une autre porte. `demo_envoyer` / `demo_reset_envoi` exécutables par tout compte connecté. | Haute | Agent du centre seulement (relais, backend, base) ; fonctions réservées au serveur. | `apps/backend/app/main.py`, `apps/backend/sql/06_demo_envoi.sql` |
| 3 | **Traversée de chemin dans le relais** `/api/backend` : `app/../admin/messages` passait le filtre des rôles (motif `app/`), puis `fetch` le normalisait en `/admin/messages` : tous les messages avec prénoms et numéros de téléphone, et les routes d'administration (`/admin/regles`, `/admin/comptes`…), pour n'importe quel compte connecté. | Haute | Segments `.`, `..`, vides ou contenant `/` refusés (404). | `apps/frontend/src/app/api/backend/[...chemin]/route.ts` |
| 4 | Routes d'écriture sans contrôle de l'enfant : vaccins, pesées, acte de naissance, vocal d'orientation, écoute d'un message. Un agent écrivait dans le dossier d'un enfant d'un autre centre ; une éducatrice pouvait cocher des vaccins. | Moyenne | `enfant_accessible` sur chaque route (vaccins et acte : agent seulement) ; « écouté » seulement en simulation. | `apps/backend/app/routes_app.py` |
| 5 | Webhook WhatsApp sans signature en mode simulation (le mode actuel sur Render) : n'importe qui sur Internet pouvait envoyer de fausses réponses « 1 » / « 2 » des familles. | Moyenne | Signature Meta toujours exigée ; en simulation, les réponses passent par `/simulation/reponse` (jeton du backend, agent du centre). | `apps/backend/app/main.py` |
| 6 | Pas de blocage après des essais de mot de passe ratés (connexion directe à Supabase Auth depuis le navigateur). | Moyenne | Connexion par le serveur de l'application : 5 échecs par e-mail en 15 minutes, ou 20 par adresse IP, bloquent 15 minutes. | `apps/frontend/src/app/api/connexion/route.ts`, `apps/backend/app/connexion.py`, `sql/15_securite_connexion.sql` |
| 7 | `02_views.sql` redonnait à `anon` les vues nominatives (`v_message_log`, `v_alerts_list`, `v_demo_child`) si on le rejouait après le 06. Les vues agrégées du pilotage étaient lisibles avec la seule clé publique. | Moyenne | Droits fixés dans le 02 lui-même : référentiels pour tous, vues agrégées pour les comptes connectés, vues nominatives pour le serveur seul. | `sql/02_views.sql`, `sql/15_securite_connexion.sql` |
| 8 | Les routes Structures et Comptes du backend faisaient confiance au relais pour le rôle. | Faible | Le backend revérifie le rôle dans la base (`roles_permis`). Idem pour les annonces. | `apps/backend/app/securite.py`, `comptes.py`, `routes_app.py` |
| 9 | Comparaison du jeton du backend à temps variable. | Faible | `secrets.compare_digest`. | `apps/backend/app/securite.py` |
| 10 | Aucun en-tête de sécurité HTTP (relevé dans `next.config.ts` ; ZAP le signalerait). | Faible | `X-Frame-Options`, `frame-ancestors`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (caméra et micro pour l'application seulement), HSTS. | `apps/frontend/next.config.ts` |

## Vérifications sans faille

- **Injection SQL** : relecture du backend, toutes les valeurs passent en paramètres (`%s`,
  `%(nom)s`). Les seuls noms construits dans une requête (`comptes.py`) viennent de constantes
  du code. Le navigateur n'écrit jamais en SQL : il lit par l'API de Supabase (RLS).
- **Règles d'accès**, testées sur la copie avec chaque compte et avec la clé publique :

  | Lecture | Clé publique | Agent (centre 1) | Éducatrice (garderie 1) | Pilotage |
  |---|---|---|---|---|
  | Enfants | refusé | 51 (son centre) | 15 (sa garderie) | 0 |
  | Enfants d'un autre centre | refusé | 0 | — | 0 |
  | Téléphones des parents | refusé | 51 | 15 | 0 |
  | Vaccins (rendez-vous) | refusé | 1 173 | 0 | 0 |
  | Messages | refusé | 95 | 0 | 0 |
  | Acte de naissance | refusé | 51 | 0 | 0 |
  | Journal nominatif `v_message_log` | refusé | refusé | refusé | refusé |
  | Profils | refusé | le sien | le sien | le sien |

  Les fonctions du moteur, essayées une à une avec chaque compte : 22 cas conformes (refus pour
  l'éducatrice, le pilotage, un agent d'un autre centre et `anon` ; accord pour l'agent du
  centre et le serveur ; refus de la démo quand elle est coupée). L'avance rapide de l'agent a
  été refaite sur un enfant qui a un rendez-vous à venir (le premier enfant essayé n'en avait pas).
- **Secrets** : aucun dans l'historique git (recherche des clés Supabase `sb_secret_`, jetons
  JWT, jetons Meta `EAA…`, chaînes de connexion avec mot de passe). `.env`, `.env.local` et
  `supabase_passwoed.txt` sont ignorés partout. Le navigateur ne reçoit que l'URL de Supabase
  et la clé publique ; `BACKEND_TOKEN` et la clé d'administration restent sur les serveurs.
- **Dépendances** : `npm audit` (application et scripts) : 0 vulnérabilité ; `pip-audit`
  (backend) : aucune vulnérabilité connue.

## Ce qui reste à faire par l'équipe, sur la copie de démonstration

Ces outils attaquent un serveur : à lancer **uniquement sur une copie** (projet Supabase de
démo et backend de test), jamais sur la version du jury.

1. **sqlmap** sur chaque route du backend, avec le jeton de test :
   `sqlmap -u "https://<backend-de-test>/app/enfants/<id>/pesees" --method POST --data '{"date":"2026-12-03","poids_kg":5}' --headers "Authorization: Bearer <jeton>\nContent-Type: application/json" --batch --level 3`
   (idem pour `/app/enfants`, `/app/annonces`, `/admin/comptes`, `/connexion/verifier`).
2. **OWASP ZAP**, analyse de base : `docker run -t zaproxy/zap-stable zap-baseline.py -t https://<application-de-test>`.
3. **Conseiller de sécurité de Supabase** : Dashboard > Advisors > Security Advisor, corriger
   chaque alerte « Function Search Path Mutable », « Security Definer View », « RLS disabled ».
4. **Limites de Supabase Auth** : la connexion directe à Supabase Auth (sans passer par
   l'application) n'est freinée que par sa limite par adresse IP. Dans Dashboard >
   Authentication > Rate Limits, garder une limite basse pour les connexions ; pour fermer tout
   à fait cette porte, activer le CAPTCHA de Supabase (Attack Protection), ou le « Password
   Verification Hook » sur une offre payante.
5. **Comptes de démonstration** : changer leurs mots de passe après la finale (ils ont été
   donnés au jury) ; la double authentification est dans la partie de Blaise.

## Mise en ligne

Remplacé le 4 décembre par la mise en ligne de la fusion dans master : `cd scripts && npm run db:4dec`
(ordre et contrôles dans `sql/README.md`). Puis déployer le backend (Render) et l'application
(Vercel). Vérifier que `WHATSAPP_APP_SECRET` est réglé sur Render : sans lui, le webhook refuse
désormais tout appel (le mode simulation n'en a pas besoin).

Corrigé le 4 décembre, lors de la fusion : `Utilisateur` était utilisé avant sa définition dans
`apps/backend/app/routes_app.py` (le backend ne démarrait pas) ; huit fonctions SQL reçoivent un
`search_path` fixe (alerte « Function Search Path Mutable » du conseiller de sécurité).
