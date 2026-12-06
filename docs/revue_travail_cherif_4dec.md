# Revue du travail de Cherif — fusion dans master et mise en ligne du 4 décembre 2026

Ce document récapitule ce qui a été vérifié, corrigé et supprimé dans le travail de Cherif
fusionné dans `master`, puis mis en ligne sur Supabase, Render et Vercel. Il sert de trace pour
l’équipe et de compte rendu de revue avant la finale du 10 décembre.

- Dépôt : `ɖevi_ƒe_agbalẽ_Hack4Children_2026`
- Merge de référence : `c20389f` — « Fusion du travail de Cherif (cherif/issues) dans master »
- Commits de finition : `4e4548d` (mère relais retirée), `77626e6` (scripts SQL déplacés dans `sql/`)
- Commit de ménage : `a1a0725` — « menage » (corrections de cette revue déjà intégrées)
- Commit de mise à jour : `387e590` — « mise a jour » (nettoyage documentaire et revue)
- Périmètre de la revue : `README_FINALE.md` §6 « Cherif » et §3.1, avec `sql/README.md` et
  `docs/audit_securite_3dec.md` comme références techniques.
- Aucun export Redmine n’est présent dans le dépôt : la répartition de `README_FINALE.md` fait foi.

## 1. Résumé exécutif

Le travail de Cherif est **globalement conforme et complet** sur les points qui lui sont assignés :
sécurité des fonctions SQL, journal des actions, districts, alertes, score de risque, anti-doublon,
annonces, carte et indicateurs du tableau de bord, rendez-vous chez le spécialiste, courbes OMS,
conseil nutrition, et retrait de la mère relais et de l’activité d’éveil.

La revue a toutefois trouvé et corrigé **deux défauts fonctionnels** :

1. la vue des dépistages comptait des dépistages d’enfants sortis de la tranche d’âge ;
2. une éducatrice pouvait faire enregistrer un acte de naissance ou des vaccins déjà faits par
   l’API d’inscription, alors que ces données sont réservées à l’agent de santé.

Une **route morte** contraire à la décision de Gerson (vocal d’orientation automatique) a été
supprimée. Trois **notices obsolètes** et une **ancienne copie du catalogue** ont été retirées,
et leurs références mises à jour.

Le 4 décembre, la séquence SQL de mise en ligne a été exécutée. La variable
`REGLES_INTERVALLE_S=3600` est nécessaire sur Render pour que le moteur de règles tourne tout
seul ; elle ne remplace pas les scripts SQL et ne fait pas partie de la migration.

## 2. Ce qui est validé

| Point assigné à Cherif | Ce qui a été vérifié | Verdict |
|---|---|---|
| Corriger la faille des cinq fonctions SQL | `run_rules`, `demo_fast_forward`, `demo_reset_child`, `ack_alert`, `resolve_alert` vérifient le rôle et le centre ; `anon` est révoqué dans `04_rules.sql` et `06_securite_roles.sql` ; rejouer `04` après `06` ne rouvre plus les fonctions. | Conforme |
| Audit de sécurité et test d’intrusion | `docs/audit_securite_3dec.md` : 10 failles corrigées, dont la traversée de chemin du relais `/api/backend`, le webhook non signé et les routes de démo. | Conforme sur le rapport ; sqlmap/OWASP ZAP restent à faire (voir §9) |
| Journal des actions | `sql/16_journal_actions.sql` : table `journal_actions`, trigger qui interdit modification et effacement, écriture backend à chaque action, onglet « Historique » pour l’agent. | Conforme |
| Pilotage global (UNICEF + administration) | `sql/26_pilotage_global.sql` : fusion des anciens comptes `admin` dans `pilotage` ; trois rôles seulement ; le pilotage voit et gère toutes les zones, structures, comptes, annonces et alertes graves, sans filtre de district. | Conforme au modèle du 4 décembre |
| Alertes lues dans la table `alerts` | `sql/17_alertes_risque.sql` : lecture par rôle et par centre, fermeture automatique des alertes quand la cause disparaît, actions « prise en charge » et « résolue » dans le dossier. `lib/regles.ts` ne garde que les rappels d’agenda. | Conforme |
| Liste de l’agent classée par risque | Vue `v_risque_enfants`, tri par score de risque puis par urgence, colonne et pastille « Risque » dans l’accueil agent et `/enfants`. | Conforme |
| Anti-doublon garderie / centre de santé | `sql/18_doublons.sql`, `apps/backend/app/doublons.py`, écran « Doublons à vérifier » réservé à l’agent, fusion dans le dossier existant, deux numéros gardés, ancienne carte QR valable. | Conforme |
| Confidentialité des annonces | `sql/19_annonces.sql`, `apps/backend/app/annonces.py` : ciblage calculé par le serveur, 20 familles minimum, 2 annonces par semaine, validation par une autre personne, journal, désabonnement « 0 ». | Conforme |
| Carte dans le tableau de bord de pilotage | `sql/22_tableau_de_bord.sql`, `components/carte-zones.tsx` : un cercle par zone, taille selon les enfants suivis, couleur selon l’indicateur ; positions approximatives. | Conforme |
| Dépistages réalisés, taux d’écoute, export | Cartes « Dépistages aux âges clés » et « Écoute des messages », bouton « Exporter » en CSV agrégé sans nom. | Conforme après correction de la vue (voir §3) |
| Rendez-vous chez le spécialiste après « à orienter » | `sql/21_specialiste.sql`, règle R12, alerte `referral`, saisie du passage dans l’onglet Développement, fermeture de l’alerte. | Conforme |
| Courbes OMS (poids, taille, IMC, poids pour la taille) | `components/courbe-oms.tsx`, `lib/oms.ts`, `lib/lecture-oms.ts`, données OMS dans `src/data/` ; cassures à 2 ans et 87 cm, sept lignes de z, lecture OMS. | Conforme ; seuils du poids pour la taille à valider par Gerson |
| Conseil nutrition hebdomadaire | R13 et R14 dans `04_rules.sql`, cinq audios de nutrition, catalogue backend, interrupteurs `parametres` coupés par défaut. | Conforme ; R14 reste coupé tant que `nutrition_suivi` manque |
| Retrait de la mère relais | Route, page, règle R4b et script d’ajout supprimés ; `sql/24_retrait_mere_relais.sql` nettoie une base où l’ancien script aurait tourné. | Conforme ; compte Auth à supprimer à la main |
| Retrait de l’activité d’éveil | Règle R15, ids catalogue et envois supprimés ; seule reste la ligne de nettoyage `delete from parametres ... 'activite_eveil_actif'`. | Conforme |

## 3. Corrections apportées

### 3.1 Vue des dépistages — `sql/22_tableau_de_bord.sql`

**Avant** : `v_screening_by_zone` comptait tous les dépistages de la zone, y compris ceux
d’enfants qui avaient dépassé l’âge des questionnaires. Le taux affiché pouvait donc être
faussé, et les compteurs `ok`, `a_surveiller`, `a_orienter`, `specialiste_vu` et `last_30d`
ne portaient pas sur les mêmes enfants que le dénominateur.

**Après** : la jointure ne retient que les enfants encore en âge (`and e.en_age`). Les
dépistages des enfants sortis de la tranche ne gonflent plus le taux.

- Fichier : `sql/22_tableau_de_bord.sql`, vue `v_screening_by_zone`
- Action : rejouer `22_tableau_de_bord.sql` si la version exécutée avant la revue ne contient
  pas `and e.en_age`.

### 3.2 Acte de naissance et vaccins — `apps/backend/app/routes_app.py`

**Avant** : à l’inscription, le backend enregistrait `acte_naissance` et `vaccins_faits` tels
que reçus, sans tenir compte du rôle. Une éducatrice pouvait donc envoyer ces champs par l’API
(le formulaire ne les affiche pas, mais l’appel reste possible) et faire enregistrer un acte de
naissance ou des vaccins, pourtant réservés à l’agent de santé.

**Après** : pour le rôle `educatrice`, `acte = false` et `vaccins_faits = []` ; les champs sont
ignorés et le journal note 0 vaccin. L’agent de santé conserve le comportement normal.

- Fichier : `apps/backend/app/routes_app.py`, fonction `inscrire`
- Effet : respect de la règle « l’éducatrice ne voit jamais les vaccins ni l’acte de naissance,
  y compris dans la base » ; aucune migration nécessaire.

### 3.3 Pilotage global et urgence vitale — `apps/backend/app/routes_app.py`

**Décision du 4 décembre** : l’UNICEF et l’administration forment un seul rôle `pilotage`,
global, sans `admin` séparé et sans pilotage par district.

**Après** : `POST /app/signalements/{id}/vu` accepte tout compte `pilotage` et marque l’urgence
de n’importe quelle garderie, sans filtre de district. La politique RLS de
`sql/20_districts.sql` autorise le pilotage à lire toutes les urgences `unicef_alerted_at`.

- Fichier : `apps/backend/app/routes_app.py`, fonction `signalement_vu`
- Effet : cohérence avec `sql/26_pilotage_global.sql` et avec la carte « Alertes graves ».
- Confidentialité conservée : le pilotage ne lit pas les dossiers nominatifs des enfants ;
  cette route ne lit que la ligne de signalement et met à jour `unicef_seen_at`.

### 3.4 Documentation et libellés

- `sql/21_specialiste.sql` : le commentaire affirmait encore qu’un vocal d’orientation partait
  automatiquement ; il est remplacé par la règle Gerson (« plus de vocal automatique ;
  proposer une consultation ou un pédiatre »).
- `apps/frontend/src/app/(app)/pilotage/page.tsx` : les codes `NUTRITION_0_5` à
  `NUTRITION_SUIVI` ont maintenant un libellé lisible dans la carte « Écoute des messages ».
- `apps/backend/README.md`, `apps/frontend/README.md` et `INTEGRATION_DEV.md` : mise à jour des
  points devenus faux (RLS, deux centres audio, présences/dépistages dans le navigateur,
  `NUTRITION_1`, `ORIENTATION`, alerte « 2 » inexistante, chemins audio).
- `apps/frontend/src/lib/store.ts` et `lib/types.ts` : commentaires « annonces et orientations »
  ramenés au seul cas des annonces.

## 4. Suppressions

### 4.1 Route morte d’orientation — backend

`POST /app/enfants/{id}/orientation` et la constante `SQL_ORIENTATION` ont été supprimés.
Cette route n’était appelée nulle part dans l’application, et elle contredisait la décision de
Gerson du 4 décembre : « plus de vocal d’orientation automatique ; le résultat reste enregistré
dans la base ». Les anciens messages `orientation` déjà en base restent lisibles (le code de
journal et les libellés historiques sont conservés) mais aucun nouveau vocal ne peut être créé.

### 4.2 Mère relais

Le rôle, la page « Mes visites », la route `/app/relais/{id}` et `sql/24_mere_relais.sql` ont
été retirés lors de l’intégration (`4e4548d`). La revue a vérifié qu’aucune occurrence du rôle
`relais` ne subsiste dans le code, les vues, les routes ou les scripts actifs. Le script
`24_retrait_mere_relais.sql` reste, lui, pour nettoyer une base où l’ancien script aurait été
exécuté.

### 4.3 Fichiers obsolètes retirés

| Fichier retiré | Raison |
|---|---|
| `README_Cherif_Blaise.md` | Note d’intégration du 20 novembre, remplacée par `README_FINALE.md` ; elle décrivait l’ancien état (présences de la garderie dans le navigateur, déparasitage sans audio, anciennes limites de la démo). |
| `donnees_sante/README_Cherif.md` | Ancienne notice qui demandait de créer les tables `calendrier_vaccinal` et `oms_reference` : ce sont aujourd’hui des vues de compatibilité (`sql/02_views.sql`). La suivre créerait des conflits. |
| `donnees_sante/README_Blaise.md` | Même ancienne notice, pour les écrans ; remplacée par `INTEGRATION_DEV.md`, `apps/frontend/README.md` et `donnees_sante/README.md`. |
| `voix/correction_catalogue_messages.xlsx` | Ancienne copie de travail du catalogue (16 messages, anciens ids `nutrition_1`, `depistage`, `orientation`), remplacée par `voix/catalogue_messages.xlsx` (32 lignes, messages et audios du 4 décembre). |

Les références à ces fichiers ont été retirées de `README.md`, de `donnees_sante/README.md` et
de `INTEGRATION_DEV.md`. `README.md` porte désormais un bandeau « document historique : état au
22 novembre » et renvoie à `README_FINALE.md`.

**Conservés volontairement** : `README_FINALE.md` (répartition finale), `INTEGRATION_DEV.md`
(guide technique, mis à jour), `README.md` (histoire du prototype), `docs/` (pièces du dossier,
plan, validation Gerson), `docs/corrections_21_nov_2026.txt` (trace historique),
`voix/01_test_mms_ewe.ipynb` (réglages de voix) et les livrables PDF/DOCX/PPTX.

### 4.4 Bouton « Envoyer un vocal » de la garderie — retiré après la revue

À la demande de Jérôme, le bouton désactivé « Envoyer un vocal (bientôt) » de l’écran
« Signaler un problème » a été supprimé, avec sa chaîne :

- bouton et icône `Mic` retirés de `signalement.tsx` ;
- champ `canal` retiré de `SuiteSignalement` côté frontend (`store.ts`) et côté backend
  (`routes_app.py`) ; l’action « parents » n’écrit plus de canal, seulement la date de contact ;
- champ `canalParents` retiré de `Signalement` et du mapping `base.ts` ; la colonne
  `parents_channel` reste dans `sql/10_garderie.sql` pour d’éventuelles anciennes lignes, mais
  l’application ne la lit ni ne l’écrit plus ;
- phrase « ou vocal qu’elle enregistre » retirée de `README_FINALE.md` §2 ;
- ligne « Envoyer un vocal enregistré par l’éducatrice... » retirée de `README_FINALE.md` §4
  et de `docs/Reste_a_faire_finale.docx` ;
- plan du prototype aligné : `docs/Plan_prototype_repartition_taches.docx` et `.pdf` ne
  proposent plus le vocal enregistré par l’éducatrice (seul l’appel aux parents reste).

Le bouton « Appeler les parents », le numéro de téléphone, la réponse des parents et la clôture
du signalement restent inchangés. Aucune autre fonctionnalité de la garderie n’a été modifiée.

## 5. Scripts SQL exécutés sur Supabase

La séquence ci-dessous est celle de `sql/README.md` pour la mise en ligne du 4 décembre, sur une
base où `01` à `14` étaient déjà passés. Elle a été exécutée dans le SQL Editor, un fichier après
l’autre.

```text
04_rules.sql
06b_demo_envoi.sql
02_views.sql
15_securite_connexion.sql
16_journal_actions.sql
17_alertes_risque.sql
18_doublons.sql
19_annonces.sql
21_specialiste.sql
22_tableau_de_bord.sql
23_poids_taille.sql
24_retrait_mere_relais.sql
20_districts.sql
26_pilotage_global.sql
02_views.sql          (deuxième passage, après 26)
25_reference_poids_taille.sql
controles.sql         (lecture seule)
```

### 5.1 Pourquoi cet ordre

- `04` doit précéder `02` et `06b` : il crée `appel_serveur()`, `demo_active()` et les paramètres.
- `02` doit passer avant `15`–`24`, puis **une seconde fois après `26`** : le second passage
  applique le pilotage global aux vues (`zones_visibles`, `v_kpis`, etc.).
- `19` doit précéder `20` : `20` ajoute `annonces.district_id`.
- `20` doit précéder `26` : `26` fusionne `admin` dans `pilotage` et supprime le rattachement
  des comptes de pilotage aux districts.
- `23` doit précéder `25` : `25` alimente `who_weight_for_height`, créée par `23`.
- `controles.sql` se lance en dernier ; il ne modifie rien.

À ne pas lancer dans cette séquence : `01_schema.sql`, `03_seed_demo.sql`, `05_demo.sql`,
`06_securite_roles.sql`, `07_comptes_structures.sql`, `08_alertes_croissance.sql`,
`09_reset_demo.sql` et `10` à `14` (déjà passés). `09_reset_demo.sql` n’est pas une migration :
il supprime des messages et des annonces, et ne sert qu’avant une répétition de démonstration.

### 5.2 Changements de schéma et de données

| Script | Nature du changement |
|---|---|
| `04_rules.sql` | Fonctions et triggers ; paramètres `demo_active`, `conseil_nutrition_*`, `suivi_nutrition_actif` ; **suppression** de `activite_eveil_actif` ; mise à jour de `conseil_nutrition_tranches`. |
| `06b_demo_envoi.sql` | Fonctions `demo_envoyer` et `demo_reset_envoi` ; droits réservés au serveur. |
| `02_views.sql` | Vues et droits ; deuxième passage avec filtre district. |
| `15_securite_connexion.sql` | Table `connexions_essais` ; vues agrégées retirées à `anon`. |
| `16_journal_actions.sql` | Table `journal_actions`, index, trigger de lecture seule, RLS. |
| `17_alertes_risque.sql` | Politique `alerts` par rôle/centre ; triggers de fermeture ; vue `v_risque_enfants`. |
| `18_doublons.sql` | Tables `doublons_possibles`, `enfants_fusionnes` ; fonctions `prenom_cle`, `telephone_cle`, `fusionner_enfants`. |
| `19_annonces.sql` | Table `annonces`, `messages.annonce_id`, `guardians.annonces_refusees_at`, fonction `familles_cibles`, paramètres. |
| `20_districts.sql` | Table `districts` (étiquette géographique) ; **données** : Golfe, toutes les zones existantes passent au Golfe, `zones.district_id` devient NOT NULL, `annonces.district_id` = 1 ; policies `daycare_incidents` et `child_protection_reports` ouvertes au pilotage global. |
| `21_specialiste.sql` | Colonnes `specialiste_vu_le`, `specialiste_note`, `specialiste_note_par` ; paramètre de délai. |
| `22_tableau_de_bord.sql` | **Données** : positions `lat/lng` approximatives des 6 quartiers ; vues `v_zones_carte`, `v_screening_by_zone`, `v_listen_by_template`. |
| `23_poids_taille.sql` | Table `who_weight_for_height`, colonne `weigh_ins.wfh_z`, trigger de calcul. |
| `24_retrait_mere_relais.sql` | **Données** : suppression des alertes `relais_visite` et des profils `role='relais'` ; contraintes de rôle ; suppression de `profiles.zone_id`. |
| `26_pilotage_global.sql` | **Données** : comptes `admin` → `pilotage`, `profiles.district_id` remis à NULL pour le pilotage ; contrainte de rôle à 3 valeurs ; policy `lecture_profil` du pilotage. |
| `25_reference_poids_taille.sql` | **Données** : 484 lignes OMS (131 + 131 + 111 + 111) et recalcul de `weigh_ins.wfh_z`. |
| `controles.sql` | Lecture seule : 7 tables attendues, `anon` sans `run_rules`, paramètres, 484 lignes, 6 zones cartographiées. |

**Points de vigilance :**

- `25` et `npm run db:reference` se recouvrent : les deux chargent les tables OMS du poids pour
  la taille. En SQL Editor, `25` suffit pour cette fonctionnalité ; `db:reference` recharge aussi
  les autres référentiels et recalcule `z_score`, `status`, `trend`, etc.
- `20` suppose qu’il n’y avait que le Golfe avant la migration. C’était vrai pour la démo.
- `22` écrit des positions approximatives : à corriger si besoin, sans rejouer tout le script.
- `24` ne supprime pas le compte Auth `relais@example.com` : le profil est supprimé, le compte
  doit être retiré à la main dans Supabase Auth.
- `controles.sql` doit afficher 484 lignes dans `who_weight_for_height` et 6 zones dans
  `v_zones_carte` (plus si de nouvelles zones ont été créées).

## 6. Cartes ajoutées au tableau de bord

| Carte / élément | Où | Pour qui | Demandée ? | Verdict |
|---|---|---|---|---|
| « Dépistages aux âges clés » | Tableau de bord pilotage | pilotage | Oui, §6 | Validée, vue corrigée |
| « Écoute des messages » (par type) | Tableau de bord pilotage | pilotage | Oui, §6 | Validée |
| Onglet « Carte » (`CarteZones`) | Tableau de bord pilotage | pilotage | Oui, §6 | Validée |
| Bouton « Exporter » (CSV agrégé) | Tableau de bord pilotage | pilotage | Oui, §6 | Validée |
| « Alertes graves » (UNICEF) | Tableau de bord pilotage | pilotage | Oui, §2 et §4 | Validée ; seule carte avec prénom + téléphone |
| « Doublons à vérifier » | Accueil agent | agent uniquement | Oui, §6 anti-doublon | Validée |
| Colonne / pastille « Risque » | Accueil agent et `/enfants` | agent uniquement | Oui, §6 | Validée |
| Onglet « Historique » | Carnet enfant | agent, jamais éducatrice | Oui, §6 journal | Validée |
| Carte « Alertes » du dossier | Carnet enfant | agent uniquement | Oui, §6 | Validée |

Aucune carte hors périmètre n’a été ajoutée. Les cartes « Enfants à risque élevé », « Signaux à
suivre », « Couverture par vaccin » et « Évolution 12 mois » existaient avant cette tâche. Aucune
carte nominative n’est visible par l’éducatrice ; aucune carte nominative n’est visible du
pilotage en dehors d’« Alertes graves ».

## 7. Routes backend ajoutées ou modifiées

| Route | Rôle autorisé | Fonction | Verdict |
|---|---|---|---|
| `GET /admin/districts` | pilotage global | Lister les districts | Légitime |
| `POST /admin/districts` | pilotage seulement | Créer un district | Légitime |
| `GET /app/annonces/cible` | pilotage | Nombre de familles ciblées, seuils | Légitime |
| `GET /app/annonces` | pilotage | Journal des annonces | Légitime |
| `POST /app/annonces` | pilotage | Brouillon d’annonce | Légitime |
| `POST /app/annonces/{id}/valider` | pilotage | Validation par une autre personne, envoi | Légitime |
| `POST /app/annonces/{id}/annuler` | pilotage | Annulation d’un brouillon | Légitime |
| `POST /app/enfants/doublons` | agent | Chercher les dossiers ressemblants | Légitime |
| `GET /app/doublons` | agent | Doutes à trancher | Légitime |
| `POST /app/doublons/{id}` | agent | Même enfant / enfants différents | Légitime |
| `POST /app/alertes/{id}` | agent ou éducatrice destinataire | Prise en charge / résolution | Légitime |
| `POST /app/enfants/{id}/consultation` | agent / éducatrice | Journaliser l’ouverture du dossier | Légitime |
| `POST /app/enfants/{id}/specialiste` | agent | Noter le passage chez le spécialiste | Légitime |
| `POST /connexion/verifier` | serveur uniquement | Vérifier le blocage de connexion | Légitime |
| `POST /connexion/resultat` | serveur uniquement | Enregistrer un essai de connexion | Légitime |

**Routes retirées ou corrigées :**

- `POST /app/relais/{id}` : ajouté dans le merge, retiré par `4e4548d` ; aucune trace restante.
- `POST /app/enfants/{id}/orientation` : route morte, supprimée dans cette revue.
- `POST /app/signalements/{id}/vu` : préexistante, ouverte au pilotage global (plus de filtre district).
- `POST /app/enfants` : préexistante, corrigée pour ignorer acte et vaccins envoyés par une
  éducatrice.

Les routes `POST /admin/zones`, `/admin/structures` et `/admin/comptes` existaient avant le
merge ; elles ne sont pas de nouvelles routes de cette tâche.

## 8. Déploiement et variables Render

Ordre recommandé :

1. Exécuter la séquence SQL ci-dessus, puis `controles.sql`.
2. Déployer le backend sur Render (les nouvelles routes lisent `profiles.district_id` et
   `familles_cibles(int,int)`, qui n’existent qu’après `20`).
3. Déployer l’application sur Vercel.
4. Vérifier `GET /sante`, la connexion agent, une inscription et un bouton de démo.

Variables à vérifier sur Render :

| Variable | Valeur | Pourquoi |
|---|---|---|
| `REGLES_INTERVALLE_S` | `3600` | Lance `run_rules()` tout de suite puis toutes les heures ; sans cela, le moteur ne tourne que sur action ou sur les boutons de démo. |
| `ENVOI_INTERVALLE_S` | `30` (défaut) | Envoi des messages dus. |
| `WHATSAPP_APP_SECRET` | renseigné | Le webhook refuse tout appel sans signature, même en simulation. |
| `WHATSAPP_MODE` | `simulation` pour la démo | `live` seulement quand Meta est débloqué. |
| `DATABASE_URL`, `ADMIN_TOKEN` | déjà en place | Connexion base et jeton des routes serveur. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | déjà en place | Pages Structures et Comptes. |

`REGLES_INTERVALLE_S=3600` n’est **pas** un script SQL : c’est une variable d’environnement du
backend. Si le service Render gratuit s’endort, la boucle ne tourne pas pendant le sommeil ; dans
ce cas, soit garder le service éveillé, soit utiliser `pg_cron` dans Supabase avec
`select run_rules();` toutes les heures. Les deux mécanismes sont idempotents, mais il est inutile
de les activer tous les deux.

Pour la finale, garder `demo_active = true` dans `parametres` (valeur par défaut). Pour une vraie
production, le passer à `false`.

## 9. Points ouverts

- **Audit** : `sqlmap` et OWASP ZAP sur une copie en ligne, ainsi que le conseiller de sécurité
  Supabase, ne sont pas faits. Le rapport `docs/audit_securite_3dec.md` le précise déjà.
- **Compte `relais@example.com`** : le profil est supprimé par `24_retrait_mere_relais.sql`, mais
  le compte Auth doit être supprimé à la main dans Supabase (Authentication > Users).
- **Tests** : `pytest` et `next build` n’ont pas été lancés dans l’environnement de revue ; seule
  la compilation Python (`compileall`) et la relecture des diffs ont été faites. À lancer chez
  vous après déploiement.
- **Base en ligne** : la séquence SQL est celle exécutée le 4 décembre ; si `22` a été lancé avant
  la correction, le rejouer pour bénéficier du filtre `e.en_age`.
- **Anti-doublon multi-districts** : `doublons.py` autorise, pour un agent, les enfants sans
  centre, et pour une éducatrice, les enfants sans garderie, sans filtre de district. Sur la démo
  mono-district, c’est sans effet ; avant le pilote, décider si le rapprochement doit être limité
  au centre partenaire ou au district.
- **Poids pour la taille** : les seuils d’action restent à valider par Gerson ; le z-score est
  calculé et tracé, mais n’entre pas encore dans les alertes.

## 10. Fichiers modifiés ou supprimés dans cette revue

| Fichier | Nature | Motif |
|---|---|---|
| `sql/22_tableau_de_bord.sql` | Modifié | Vue des dépistages limitée aux enfants en âge. |
| `apps/backend/app/routes_app.py` | Modifié | Acte/vaccins ignorés pour l’éducatrice ; route d’orientation supprimée ; `signalement_vu` limité au district ; canal vocal retiré du signalement. |
| `sql/21_specialiste.sql` | Modifié | Commentaire aligné sur la décision Gerson. |
| `apps/frontend/src/app/(app)/pilotage/page.tsx` | Modifié | Libellés des messages de nutrition. |
| `apps/frontend/src/lib/store.ts` | Modifié | Commentaire sur les messages locaux ; champ `canal` retiré de `SuiteSignalement`. |
| `apps/frontend/src/lib/types.ts` | Modifié | Commentaire sur les messages préparés localement ; champ `canalParents` retiré. |
| `apps/frontend/src/components/signalement.tsx` | Modifié | Bouton « Envoyer un vocal » et icône `Mic` retirés. |
| `sql/10_garderie.sql` | Modifié | Commentaire : `vocal` n’est plus écrit par l’application. |
| `README_FINALE.md` | Modifié | Mention du vocal de la garderie retirée (§2 et §4). |
| `docs/Reste_a_faire_finale.docx` | Modifié | Ligne « envoyer un vocal enregistré par l’éducatrice » retirée. |
| `docs/Plan_prototype_repartition_taches.docx` | Modifié | Scénario de garderie aligné : appel aux parents seulement. |
| `docs/Plan_prototype_repartition_taches.pdf` | Modifié | Version PDF régénérée après alignement. |
| `apps/backend/README.md` | Modifié | Points de vigilance réalignés (RLS, webhook, alerte « 2 »). |
| `apps/frontend/README.md` | Modifié | Écrans, centres, présences/dépistages, données. |
| `INTEGRATION_DEV.md` | Modifié | Vues, RLS, codes de messages, audio, centres. |
| `README.md` | Modifié | Bandeau historique et renvoi vers `README_FINALE.md`. |
| `donnees_sante/README.md` | Modifié | Références des notices, audio, vérifications. |
| `README_Cherif_Blaise.md` | Supprimé | Note d’intégration du 20 novembre, remplacée. |
| `donnees_sante/README_Cherif.md` | Supprimé | Ancienne notice, tables devenues des vues. |
| `donnees_sante/README_Blaise.md` | Supprimé | Ancienne notice, remplacée. |
| `voix/correction_catalogue_messages.xlsx` | Supprimé | Ancienne copie du catalogue, remplacée par `voix/catalogue_messages.xlsx`. |

## 11. Conclusion

Le travail de Cherif est conforme au périmètre de `README_FINALE.md` §6. Les corrections
apportées ne changent pas les fonctionnalités demandées : elles sécurisent les rôles et
l’exactitude de la carte « Dépistages aux âges clés ». Le 4 décembre, le rôle `admin` a été
fusionné dans un `pilotage` global : plus de pilotage par district, mais la confidentialité
des dossiers enfants est conservée. La route d’orientation automatique, contraire à la décision
de Gerson, a été retirée ; la mère relais et l’activité d’éveil avaient déjà été retirées lors
de l’intégration. Les documents obsolètes ont été enlevés et les guides actifs renvoient
désormais à l’état du 4 décembre.
