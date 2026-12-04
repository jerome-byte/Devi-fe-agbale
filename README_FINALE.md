# Finale du 10 décembre : qui fait quoi

De Jérôme, le 2 décembre 2026. Cette page répartit entre nous tout ce qui reste à faire avant la finale, et ce qui viendra pendant le pilote.

La liste complète et détaillée est dans `docs/Reste_a_faire_finale.docx`. Le plan du prototype (`docs/Plan_prototype_repartition_taches.docx`) a été mis à jour le même jour.

## 1. Comment on travaille

```bash
git checkout master
git pull origin master
```

- Une branche par sujet, par exemple `git checkout -b finale/presences-garderie`, puis une pull request.
- Cochez vos cases dans ce fichier (`- [x]`) quand une tâche est finie, dans la même pull request.
- Rappels : aucun secret dans git (`.env`, clés, mots de passe), uniquement des données fictives. Pour le prototype, tout passe par WhatsApp.
- Les points marqués **(dossier)** sont promis dans notre dossier de candidature mais n'étaient pas dans le plan. Pour chacun, on choisit ensemble : le construire, le montrer en maquette, ou le présenter comme une étape du pilote.

## 2. Décisions déjà prises

- **Langue** : on reste sur l'éwé seul pour le moment. Pas de mina ni de kabiyè pour la finale.
- **Éveil : supprimé** (2 décembre). Ni vidéos d'éveil, ni activité d'éveil chaque semaine.
- **Voix : audios générés à l'avance** (2 décembre). La voix fabriquée au moment de l'envoi (n'importe quel prénom, n'importe quel centre) est abandonnée pour la finale : il faut l'héberger, et Hugging Face fait désormais payer. Le travail est rangé dans `_archive/voix_dynamique/` (ignoré par git) pour le pilote. Jérôme génère les audios dans Colab ; à l'inscription, les enfants prennent un des prénoms qui ont leurs audios.
- **Garderie : la règle (2 décembre).**
  - **L'éducatrice voit le numéro de la mère**, pour pouvoir appeler les parents. Elle ne voit jamais les vaccins ni l'acte de naissance.
  - **L'agent de santé n'est jamais alerté.**
  - **Les parents sont prévenus d'abord** (appel, ou vocal qu'elle enregistre), **puis les secours avec leur accord** (118 sapeurs-pompiers, 8200 numéro vert). Elle propose les secours si l'enfant ne respire plus ou respire très mal, fait des convulsions ou perd connaissance. Un bouton « Urgence : appeler les secours » reste disponible si l'enfant ne peut pas attendre.
  - **L'UNICEF est alerté si c'est grave** (urgence vitale, enfant en danger), dans la carte « Alertes graves » du pilotage, avec le prénom de l'enfant et le numéro des parents. C'est la seule exception à la règle « le pilotage ne voit aucun nom ».
- **Suspicion de maltraitance** : elle passe par les parents ; si c'est grave, bouton « Enfant en danger » : signalement confidentiel transmis à l'UNICEF.
- **Dépistage « à orienter »** : le résultat est enregistré dans la base et une alerte part vers les parents.

## 3. À faire en premier (cette semaine)

1. **Cherif** : corriger la faille des cinq fonctions SQL (voir sa partie). Le jury utilise les comptes de démo.
2. **Blaise** : vérifier comment part l'envoi WhatsApp et demander tout de suite l'approbation du modèle de message à Meta. Le délai ne dépend pas de nous.
3. **Blaise** : brancher le vrai numéro WhatsApp de Meta.
4. **Gerson** : remplir `docs/Validation_Gerson_garderie.docx` (signes d'urgence vitale, cas « graves » de maltraitance, questions du dépistage).

## 4. Jérôme : garderie, voix et langues

### Garderie
- [x] **Prévenir les parents.** Fait le 2 décembre : bouton « Signaler un problème » sur la fiche ; appel des parents, leur réponse, la clôture ; avec l'accord des parents, l'appel des secours (118 ou 8200), qui alerte l'UNICEF, comme le bouton « C'est devenu grave » (carte « Alertes graves » sur le tableau de bord du pilotage). Aucune alerte à l'agent de santé. `sql/10_garderie.sql`, `sql/13_alertes_unicef.sql` et `sql/14_accord_secours.sql` (ordre corrigé le 2 décembre : parents d'abord, secours avec leur accord).
- [ ] **Envoyer un vocal enregistré par l'éducatrice aux parents** (bouton déjà affiché, désactivé). Même chaîne audio que les vocaux du pilotage.
- [ ] **Validations de Gerson** à intégrer : signes d'urgence vitale, exemples de cas « graves », questions du dépistage. Document envoyé : `docs/Validation_Gerson_garderie.docx`.
- [x] **Afficher le téléphone des parents à l'éducatrice**, et toujours jamais les vaccins ni l'acte de naissance, y compris dans la base.
  - Fait le 2 décembre : bouton « Appeler les parents » en haut de la fiche, numéro dans la liste des enfants.
  - Fait le 2 décembre : la base ne laisse plus l'éducatrice lire les vaccins, les messages, les alertes qui ne lui sont pas destinées, ni l'acte de naissance (vue `v_actes_naissance`, réservée à l'agent). Règles dans `sql/10_garderie.sql` (vaccins, messages, alertes), `sql/11_acte_naissance.sql` (acte) et `sql/06_securite_roles.sql`.
- [x] **Présences dans la base.** Fait le 2 décembre : table `attendances`, enregistrée par le backend ; l'arrivée reste après une déconnexion et se voit sur tous les appareils.
- [x] **Dépistage partagé avec les parents.** Fait le 2 décembre : table `screenings` ; « À orienter » envoie le vocal d'orientation aux parents dans la même opération.
- [x] **Maquette du questionnaire de dépistage.** Fait le 2 décembre : 6 questions par âge clé (9, 18, 24, 36 et 48 mois) et une question sur la perte d'acquis, réponses Oui / Non, résultat suggéré (rien à signaler, à surveiller, à orienter) que l'éducatrice peut changer. Les réponses sont gardées (`sql/12_garderie_protection.sql`). Questions et règle rédigées par l'équipe dans `apps/frontend/src/lib/depistage.ts` : Gerson doit les relire et les remplacer au besoin.
- [x] **Signalement d'un enfant en danger** (dossier). Fait le 2 décembre : bouton « Enfant en danger » sur la fiche (éducatrice et agent), appel d'Allô 1011, catégorie et faits. Transmis à l'UNICEF (carte « Alertes graves » du pilotage, avec prénom, numéro des parents et garderie) ; ni la famille, ni l'auteur, ni les autres utilisateurs ne peuvent le relire. `sql/12_garderie_protection.sql` et `sql/13_alertes_unicef.sql`.
- [x] **Application hors connexion**, en commençant par les écrans de la garderie. Fait le 2 décembre : une page déjà ouverte avec le réseau se rouvre sans réseau ; les arrivées, mesures et dépistages attendent le retour du réseau puis partent seuls ; un bandeau indique les actions en attente. Un signalement de problème demande le réseau : sans réseau, l'écran donne le numéro des parents, puis ceux des secours.
- [x] **Essai sur un vrai téléphone Android** : carte imprimée scannée à l'arrivée en garderie. Fait le 2 décembre, ça marche.

### Voix et langues (NLP)
- [ ] **Vocal du déparasitage.** Le texte français est dans `voix/catalogue_messages.xlsx` (ligne `rappel_deparasitage`, à faire relire par Gerson) : traduire, relancer `02_generation_audios.ipynb`, `npm run audio:sync`, ajouter `DEPARASITAGE` dans `apps/backend/app/catalogue.py`, redéployer, puis essai complet.
- [ ] **Voix des 7 centres de santé.** Les audios existent pour 6 centres. Djidjolé n'était pas généré, car la voix ne lit pas la lettre « j » : voix corrigée en « Dzidzolé » dans `prononciation.json` (2 déc.). Relancer `02_generation_audios.ipynb`, écouter Djidjolé, Hanoukopé, Adidogomé, Agoè et Baguida (accents é/è), puis `npm run audio:sync`. Ensuite, ajouter les 5 centres dans l'application (elle ne connaît que Bè-Kpota et Sylvanus Olympio) et retirer Bè-Kpota mis par défaut.
- [ ] **Centre créé par le pilotage** : son nom n'a pas d'audio tant que Jérôme ne l'a pas ajouté à `prononciation.json` et n'a pas relancé la génération. Pour la finale, on garde les centres de la démo ; voix fabriquée à la demande prévue pour le pilote (`_archive/voix_dynamique/`).
- [ ] **Traduire les nouveaux textes** de `voix/catalogue_messages.xlsx` (ajoutés le 2 déc., statut « À traduire ») : conseils de nutrition par âge (0-5 mois, 6-8, 9-11, 12-23, 2-5 ans), annonces polio, paludisme et chaleur, phrases de l'appel vocal automatique (accueil, menu 1/2/3, erreur, fin ; avec Blaise), consentement des parents, rappel de la vitamine A. Gerson relit le français avant la traduction. Le vocal de la garderie est enregistré par l'éducatrice elle-même : rien à générer.
- [ ] **Assistant WhatsApp qui répond en vocal aux questions fréquentes** (dossier), avec Cherif. Uniquement à partir de réponses validées par Gerson ; toute question médicale sérieuse va à l'agent.
- [ ] **Inscription par la famille sur WhatsApp, en vocal** (dossier), avec Blaise : comprendre le prénom, la date de naissance et le centre dits par la mère ; un agent valide ensuite.

### Coordination
- [ ] Choisir avec l'équipe, pour chaque point **(dossier)**, s'il est construit, montré en maquette ou présenté comme étape du pilote.
- [ ] Préparer le pitch de 5 minutes et la démonstration en direct ; répétition générale avec toute l'équipe.
- [ ] Supprimer la phrase isolée à la fin du plan du prototype (« le frontend ne lit pas directement cette table… »).

- [x] **Mise en ligne le 2 décembre** : scripts `10` à `13` exécutés sur Supabase, version déployée sur Vercel et Render.
- [x] **Ordre corrigé le 2 décembre** : `sql/14_accord_secours.sql` exécuté, version déployée (parents d'abord, secours avec leur accord).
- [x] **Bug corrigé le 2 décembre** : un enfant inscrit par une éducatrice n'était pas rattaché à sa garderie, et disparaissait de son écran au rechargement. `sql/10_garderie.sql` rattache aussi les enfants déjà inscrits.

## 5. Blaise : applications, WhatsApp, appels vocaux

- [ ] **Vérifier l'envoi WhatsApp en premier.** WhatsApp n'envoie un vocal qu'à une mère qui a écrit dans les dernières 24 heures, et un modèle de message approuvé ne peut pas contenir d'audio. Prévoir un modèle texte approuvé (« Votre centre de santé vous a laissé un message, touchez pour l'écouter ») : quand la mère répond, le vocal part. Demander l'approbation tôt.
- [ ] **Brancher le vrai numéro WhatsApp de Meta** sur le backend (Render), avec les seuls numéros de l'équipe autorisés ; essai complet : vocal reçu, réponse 1 et réponse 2.
- [ ] **Appel vocal automatique** pour les mères sans WhatsApp : le téléphone sonne, réponse au clavier 1, 2 ou 3. Vérifier quel fournisseur joint bien les numéros togolais.
- [ ] **Relance par appel vocal** si le vocal WhatsApp n'a pas été écouté (dossier).
- [ ] **Vocaux du pilotage vers les mères.** Enregistrer dans l'application (démarrer, arrêter, minuteur, pré-écoute, recommencer, supprimer) ; brouillon validé par une deuxième personne ; ciblage par zone et tranche d'âge ; confirmation avec le nombre de familles ; journal des diffusions. Le backend convertit l'enregistrement (WebM/Opus) en OGG/Opus.
- [ ] **Retours des mères par boutons** : « J'ai compris », « J'ai une question », « J'ai besoin d'aide ». « J'ai besoin d'aide » va à l'agent du centre de la mère, jamais au pilotage.
- [ ] **Premier accès** : changement obligatoire du mot de passe provisoire ; invitation par e-mail.
- [ ] **Double authentification (2FA)** : obligatoire pour le pilotage, puis pour les agents et les éducatrices. Supabase Auth la gère déjà ; la base doit vérifier que la session l'a passée.
- [ ] **Enfant reçu dans un autre centre** : accès au carnet par le scan, enregistré, et transfert du suivi entre centres.
- [ ] **Espace famille** ouvert par un lien WhatsApp, avec la courbe et l'historique (dossier).
- [ ] **Réimpression de la carte** à partir du numéro de téléphone (dossier). Vérifier d'abord si c'est déjà fait.
- [ ] **Récapitulatif à 6 ans** pour l'entrée à l'école (dossier). Le contenu vient de Gerson.

## 6. Cherif : base, règles, tableau de bord, sécurité

- [x] **Corriger la faille des cinq fonctions SQL** (`sql/04_rules.sql`) : `demo_reset_child`, `demo_fast_forward`, `run_rules`, `ack_alert`, `resolve_alert`. Elles contournent les règles d'accès sans vérifier le rôle : une éducatrice connectée peut effacer les messages et les alertes de n'importe quel enfant. Et réexécuter le script 04 après le 06 les rouvre aux visiteurs non connectés. Ajouter la vérification du rôle et du centre dans chaque fonction, et couper les fonctions de démonstration en production. En attendant : toujours réexécuter le 06 après le 04.
  - Fait le 3 décembre : chaque fonction vérifie le rôle et le centre (agent de son centre, administrateur, serveur) ; `anon` ne peut plus les exécuter, même si l'on rejoue le 04 après le 06 ; les routes de démo du backend vérifient aussi l'agent. Démo coupée en production par `update parametres set valeur = 'false' where cle = 'demo_active';`. À exécuter sur Supabase : `sql/04_rules.sql` puis `apps/backend/sql/06_demo_envoi.sql` (et `06_securite_roles.sql` si on le rejoue).
- [ ] **Audit de sécurité et test d'intrusion**, sur une copie de démonstration. Injection SQL : rien trouvé à la relecture du 2 décembre (le backend passe toujours les valeurs en paramètres) ; à confirmer avec sqlmap sur chaque route. Tester les règles d'accès avec chaque compte et avec la clé publique ; vérifier qu'aucune clé secrète n'est dans le navigateur ni dans git ; bloquer la connexion après plusieurs essais ratés ; conseiller de sécurité de Supabase, OWASP ZAP, `npm audit` et `pip-audit`. Écrire un court rapport : chaque faille et sa correction.
  - Fait le 3 décembre, sur une copie locale : rapport `docs/audit_securite_3dec.md` (10 failles corrigées, dont une traversée de chemin dans le relais `/api/backend`) ; règles d'accès testées avec chaque compte et la clé publique ; aucun secret dans git ; `npm audit` et `pip-audit` sans vulnérabilité ; connexion bloquée 15 minutes après 5 essais ratés (`sql/15_securite_connexion.sql`). Reste : sqlmap et OWASP ZAP sur une copie en ligne, conseiller de sécurité de Supabase (commandes dans le rapport).
- [x] **Journal des actions** : qui a inscrit, vacciné, pesé ou consulté quel dossier, et quand.
  - Fait le 3 décembre : table `journal_actions` (`sql/16_journal_actions.sql`), écrite par le backend à chaque action et à chaque ouverture d'un dossier ; ni modifiable ni effaçable ; onglet « Historique » du dossier pour l'agent ; les signalements d'enfant en danger restent visibles du seul administrateur.
- [x] **Plusieurs districts et plusieurs administrateurs.**
  - Fait le 3 décembre : `sql/20_districts.sql` (puis rejouer `02_views.sql`) ; le pilotage ne voit et ne gère que son district (chiffres, structures, comptes, annonces, alertes graves) ; l'administrateur national crée les districts et les comptes de pilotage et d'administration. Les cas graves d'un district vont au pilotage de ce district et aux administrateurs.
- [x] **Alertes lues depuis la table `alerts`**, filtrées par rôle et par centre, au lieu d'être recalculées dans le navigateur (`lib/regles.ts`).
  - Fait le 3 décembre : `sql/17_alertes_risque.sql` ; l'application lit la table `alerts` (règle de lecture par rôle et par centre) ; les alertes se ferment seules quand leur cause disparaît ; l'agent les prend en charge ou les résout depuis le dossier ; `lib/regles.ts` ne garde que les rappels d'agenda.
- [x] **Liste de l'agent classée par risque** (vue `v_child_risk`).
  - Fait le 3 décembre : vue `v_risque_enfants` (centre de l'agent) ; listes « À appeler en priorité » et « Enfants » classées par score, colonne « Risque ».
- [x] **Anti-doublon entre garderie et centre de santé** : reconnaître le même enfant (prénom, date de naissance, téléphone de la mère) et compléter le dossier existant. L'agent tranche en cas de doute ; l'éducatrice ne voit jamais cet écran. Si les deux numéros diffèrent, garder les deux.
  - Fait le 3 décembre : `sql/18_doublons.sql`, `apps/backend/app/doublons.py` ; les trois critères concordent : dossier existant complété ; doute : fenêtre « Cet enfant est peut-être déjà inscrit » à l'inscription par l'agent, et carte « Doublons à vérifier » sur son accueil (inscriptions faites par l'éducatrice) ; dossiers réunis dans le plus ancien, deux numéros gardés, ancienne carte QR valable.
- [x] **Confidentialité des annonces** : ciblage calculé par le serveur, au moins une vingtaine de familles par envoi, aucune donnée d'enfant dans un message de masse, désabonnement (répondre « 0 »), une à deux annonces par semaine au plus, journal (qui a enregistré, qui a validé, quand, combien de familles).
  - Fait le 3 décembre : `sql/19_annonces.sql`, `apps/backend/app/annonces.py`, page Annonces vocales (brouillon, validation par une autre personne, journal, écoutes) ; réponse « 0 » dans le webhook et dans le téléphone simulé. Pour la démo avec un seul compte de pilotage, voir `sql/README.md`.
- [x] **Carte dans le tableau de bord** de pilotage.
  - Fait le 3 décembre : onglet « Carte » du tableau de bord (`components/carte-zones.tsx`, `sql/22_tableau_de_bord.sql`) : un cercle par zone, taille selon les enfants suivis, couleur selon l'indicateur choisi (Penta 3, abandon, sans acte, risque). Positions des quartiers approximatives, à vérifier.
- [x] **Tableau de bord** : dépistages réalisés, taux d'écoute des messages, export des données (dossier).
  - Fait le 3 décembre : cartes « Dépistages aux âges clés » et « Écoute des messages » (par type), bouton « Exporter » (CSV des chiffres agrégés, sans nom).
- [x] **Vérifier le rendez-vous chez le spécialiste** après un dépistage « à orienter » (dossier).
  - Fait le 3 décembre : `sql/21_specialiste.sql` et règle R12 de `run_rules` (alerte à l'agent 30 jours après, si le passage n'est pas noté) ; l'agent note le passage dans l'onglet Développement, l'alerte se ferme.
- [x] **Courbes « taille pour l'âge » et « poids pour la taille »** (dossier). Les tables existent déjà dans la base ; Gerson valide.
  - Fait les 3 et 4 décembre, refait d'après les fiches PCIME fournies par Gerson : quatre courbes OMS dans l'onglet Croissance (poids pour l'âge, taille pour l'âge, poids pour taille couchée/debout, IMC pour l'âge), de la naissance à 5 ans en valeurs du z, sept lignes colorées, cassures à 2 ans et à 87 cm, points reliés, lecture de l'OMS (position, interprétation, allure de la courbe). Tables OMS du poids pour la taille téléchargées sur who.int (`donnees_sante/README.md`). Reste à Gerson : relire les libellés de lecture et valider les seuils d'action du poids pour la taille.
- [x] **Rôle de mère relais**, qui reçoit l'alerte à 7 jours (dossier), avec Blaise pour l'écran.
  - Fait le 3 décembre : `sql/24_mere_relais.sql` et règle R4b de `run_rules` ; page « Mes visites » (appeler, visite faite, famille pas trouvée, note pour le centre), sans accès au dossier ; comptes créés par le pilotage (rattachés à un quartier). Écran simple : à affiner avec Blaise. Compte de démo `relais@example.com` à créer dans Supabase Auth.
- [x] **Conseil nutrition chaque semaine**, suivi de « Avez-vous pu le faire ? » (dossier) : la règle d'envoi. Textes de Gerson, voix de Jérôme.
  - Fait le 3 décembre : règles R13 (conseil par tranche d'âge, tous les 7 jours) et R14 (« Avez-vous pu le faire ? » 3 jours après, réponse 1 ou 2 notée) ; coupées par défaut (`parametres.conseil_nutrition_actif`) en attendant les vocaux. Ids attendus du catalogue et commandes pour activer : `sql/README.md`.
- [x] **Activité d'éveil chaque semaine**, en vocal ou en courte vidéo selon l'âge de l'enfant (dossier) : la règle d'envoi. Activités de Gerson, voix et vidéos de Jérôme.
  - Fait le 3 décembre (demandé après la décision du 2 décembre de supprimer l'éveil : à confirmer en équipe) : règle R15 (vocal avant 1 an, courte vidéo ensuite), envoi de vidéos par le backend ; coupée par défaut (`parametres.activite_eveil_actif`). Ids attendus du catalogue : `sql/README.md`.

## 7. Gerson : contenus santé et terrain

Rien à coder : Gerson fournit les contenus et valide. Envoyez vos textes à Jérôme (voix) ou à la personne indiquée.

- [ ] **Urgences à la garderie** : valider la liste des signes d'urgence vitale, qui disent quand proposer aux parents d'appeler les secours (aujourd'hui : ne respire plus ou respire très mal, convulsions, perte de connaissance). Les numéros sont confirmés (118 sapeurs-pompiers, 8200 numéro vert). Pour Jérôme, en priorité. Dans `docs/Validation_Gerson_garderie.docx`, partie 1.
- [ ] **Enfant en danger** : le signalement va à l'UNICEF (décidé le 2 décembre). Donner des exemples concrets de ce qui est « grave » (signalement) et de ce qui se discute d'abord avec les parents, et ce que l'éducatrice doit noter. Pour Jérôme. Partie 2 du document.
- [ ] **Questionnaire de dépistage** : relire les questions de la maquette (`apps/frontend/src/lib/depistage.ts`, une liste par âge clé) et la règle de résultat, les corriger ou les remplacer, avec des formulations bienveillantes. Partie 3 du document.
- [ ] **Relire les textes français** de `voix/catalogue_messages.xlsx` marqués « à faire relire par Gerson » : déparasitage, vitamine A, conseils de nutrition par âge (aliments locaux), annonces polio, paludisme et chaleur, appel vocal automatique, consentement des parents. Les corriger avant que Jérôme les traduise.
- [ ] **Réponses validées** pour l'assistant WhatsApp : les questions fréquentes des mères et la bonne réponse.
- [ ] **Courbes « taille pour l'âge » et « poids pour la taille »** : valider les seuils avec Cherif.
- [ ] **Consentement des parents** (dossier) : relire le texte proposé dans `voix/catalogue_messages.xlsx` (ligne `consentement` : ce qu'on enregistre, pourquoi, leurs droits : consulter, corriger, supprimer). Jérôme l'enregistre en éwé.
- [ ] **Récapitulatif à 6 ans** (dossier) : ce qu'il doit contenir.
- [ ] **Tests avec 5 à 10 mères** : préparer les questions et mener les entretiens, avec Jérôme pour l'éwé.
- [ ] **Relire la partie santé** du pitch de la finale.

## 8. Après la finale : le pilote

- [ ] Pilote de 3 mois à Lomé (un centre de santé et une garderie), puis extension rurale à Vo. Tous, Jérôme coordonne.
- [ ] Valider les questionnaires de dépistage (dont le M-CHAT-R/F) avec des pédiatres. Gerson.
- [ ] Partenariats avec les opérateurs (Yas, Moov) pour les appels vocaux. Jérôme.
- [ ] Conformité avec la loi togolaise de 2019 sur les données personnelles. Jérôme et Cherif.
- [ ] Connexion à Wezou et au système national d'information sanitaire. Cherif et Blaise.
