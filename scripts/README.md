# Scripts de la base (Supabase)

Écrits par Cherif. Ils appliquent les fichiers de `sql/`, chargent les référentiels de
`donnees_sante/` et produisent le rapport de vérification médicale.

```powershell
cd scripts
npm install
npm run db:init        # base neuve : tous les scripts de 01 à 36, dans l'ordre de sql/README.md, puis référentiels
npm run db:demo        # recharge les données fictives (03, 05), les profils de démo, les référentiels, puis 27 à 36
npm run db:4dec        # mise en ligne du 4 décembre (04, 06b, 02, 15 à 26, 25)
npm run db:6dec        # scripts 27 à 35 (WhatsApp, retours, relance, premier accès, double authentification...)
npm run db:8dec        # script 36 (demandes de suppression)
npm run db:sql -- ../sql/37_silence_inscription.sql   # un ou plusieurs fichiers au choix
npm run db:reference   # calendrier PEV, tables OMS, vitamine A / déparasitage
npm run gerson:check   # 3 enfants de test et docs/verification_gerson_20nov.md
```

**`37_silence_inscription.sql` n'est dans aucun lanceur** (9 décembre) : le lancer avec
`npm run db:sql -- ../sql/37_silence_inscription.sql`, ou dans le SQL Editor de Supabase.

`db:init` passe `06_securite_roles.sql` et `07_comptes_structures.sql` dans le bon ordre.
Depuis le 3 décembre, rejouer `02` ou `04` après `06` ne rouvre plus rien à la clé publique.

Connexion (fichiers ignorés par git, à créer dans ce dossier) :

- `.env.local` : `NEXT_PUBLIC_SUPABASE_URL` et `SUPABASE_POOLER_HOST` ;
- le mot de passe de la base dans `SUPABASE_DB_PASSWORD` ;
- ou toute la chaîne de connexion dans `SUPABASE_DB_URL`.
