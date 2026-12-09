# Finale du 10 décembre : qui fait quoi

De Jérôme, le 2 décembre 2026. Cette page répartit entre nous tout ce qui reste à faire avant la finale, et ce qui viendra pendant le pilote.

La liste complète et détaillée est dans `docs/Reste_a_faire_finale.docx`. Le plan du prototype (`docs/Plan_prototype_repartition_taches.docx`) a été mis à jour le même jour, puis le 9 décembre. **Les points encore ouverts relevés le 9 décembre sont en section 9.**

## 1. Comment on travaille

```bash
git checkout master
git pull origin master
```

- Une branche par sujet, par exemple `git checkout -b finale/presences-garderie`, puis une pull request.
- Cochez vos cases dans ce fichier (`- [x]`) quand une tâche est finie, dans la même pull request.
- Rappels : aucun secret dans git (`.env`, clés, mots de passe), uniquement des données fictives. Pour le prototype, tout passe par WhatsApp.
- **Les données fictives ne voyagent pas dans git** : un merge ou un déploiement ne les copie pas. Sur une base neuve, il faut lancer le seed (`npm run db:demo`, ou `npm run db:init` si le schéma manque). Voir `README_MOUNIX.md` §0.
- Les points marqués **(dossier)** sont promis dans notre dossier de candidature mais n'étaient pas dans le plan. Pour chacun, on choisit ensemble : le construire, le montrer en maquette, ou le présenter comme une étape du pilote.

## 2. Décisions déjà prises

- **Langue** : on reste sur l'éwé seul pour le moment. Pas de mina ni de kabiyè pour la finale.
- **Éveil : supprimé** (2 décembre). Ni vidéos d'éveil, ni activité d'éveil chaque semaine.
- **Voix : audios générés à l'avance** (2 décembre). La voix fabriquée au moment de l'envoi (n'importe quel prénom, n'importe quel centre) est abandonnée pour la finale : il faut l'héberger, et Hugging Face fait désormais payer. Le travail est rangé dans `_archive/voix_dynamique/` (ignoré par git) pour le pilote. Jérôme génère les audios dans Colab ; à l'inscription, les enfants prennent un des prénoms qui ont leurs audios.
- **Garderie : la règle** (équipe le 2 décembre, validée par Gerson le 4 décembre).
  - **L'éducatrice voit le numéro de la mère**, pour pouvoir appeler les parents. Elle ne voit jamais les vaccins ni l'acte de naissance.
  - **L'agent de santé n'est jamais alerté.**
  - **Urgence vitale : les secours d'abord** (118 sapeurs-pompiers, 8200 numéro vert), **puis les parents**, en partant vers le centre de santé le plus proche. Signes validés par Gerson : l'enfant ne respire plus ou respire très mal, il fait des convulsions, il a perdu connaissance.
  - **Tout autre problème : les parents d'abord** (appel). Si un signe d'urgence vitale apparaît, le bouton « C'est devenu une urgence vitale » passe aux secours.
  - **L'UNICEF est alerté en cas d'urgence vitale**, dans la carte « Alertes graves » du pilotage, avec le prénom de l'enfant et le numéro des parents. C'est la seule exception à la règle « le pilotage ne voit aucun nom ».
- **Maltraitance : laissée de côté** (Gerson, 4 décembre). Le bouton « Enfant en danger » (signalement confidentiel, Allô 1011) est retiré de l'application.
- **Dépistage « à orienter »** (Gerson) : l'éducatrice ou l'agent propose aux parents d'aller consulter, ou les oriente vers un pédiatre pour un suivi. Plus de vocal d'orientation automatique ; le résultat reste enregistré dans la base.

## 3. À faire en premier (cette semaine)

1. **Cherif** : corriger la faille des cinq fonctions SQL (voir sa partie). Le jury utilise les comptes de démo. Fait le 3 décembre, fusionné dans master le 4 décembre.
2. **Blaise** : vérifier comment part l'envoi WhatsApp et demander tout de suite l'approbation du modèle de message à Meta. Le délai ne dépend pas de nous. Envoi vérifié et fenêtre de 24 h gérée le 5 décembre ; approbation du modèle à demander.
3. **Blaise** : brancher le vrai numéro WhatsApp de Meta.
4. **Gerson** : validations de la garderie reçues le 4 décembre et intégrées (`docs/Validation_Gerson_garderie.docx`).

## 4. Jérôme : garderie, voix et langues

### Garderie
- [x] **Signaler un problème.** Fait le 2 décembre, ordre validé par Gerson le 4 décembre : urgence vitale, les secours d'abord (118 ou 8200), puis les parents, en route vers le centre de santé le plus proche, et l'UNICEF est alerté (carte « Alertes graves » du pilotage) ; autre problème, les parents d'abord, leur réponse, la clôture. Aucune alerte à l'agent de santé. `sql/10_garderie.sql`, `sql/13_alertes_unicef.sql` et `sql/14_accord_secours.sql`.
- [x] **Validations de Gerson intégrées** (4 décembre) : signes d'urgence vitale, maltraitance laissée de côté, questions et règle du dépistage, âges clés (9, 18, 24, 36 et 48 mois).
- [x] **Afficher le téléphone des parents à l'éducatrice**, et toujours jamais les vaccins ni l'acte de naissance, y compris dans la base.
  - Fait le 2 décembre : bouton « Appeler les parents » en haut de la fiche, numéro dans la liste des enfants.
  - Fait le 2 décembre : la base ne laisse plus l'éducatrice lire les vaccins, les messages, les alertes qui ne lui sont pas destinées, ni l'acte de naissance (vue `v_actes_naissance`, réservée à l'agent). Règles dans `sql/10_garderie.sql` (vaccins, messages, alertes), `sql/11_acte_naissance.sql` (acte) et `sql/06_securite_roles.sql`.
- [x] **Présences dans la base.** Fait le 2 décembre : table `attendances`, enregistrée par le backend ; l'arrivée reste après une déconnexion et se voit sur tous les appareils.
- [x] **Dépistage enregistré.** Fait le 2 décembre : table `screenings`. « À orienter » : l'application propose d'appeler les parents pour leur conseiller une consultation ou un pédiatre (Gerson, 4 décembre).
- [x] **Questionnaire de dépistage validé par Gerson** (4 décembre) : 6 questions par âge clé (9, 18, 24, 36 et 48 mois) et une question sur la perte d'acquis, réponses Oui / Non, résultat suggéré (rien à signaler, à surveiller, à orienter) que l'éducatrice peut changer. Corrections de Gerson : préhension (9 mois), « Sociabilité » au lieu de « Relation aux autres », marche avec appui entre 12 et 14 mois et autonome entre 14 et 24 mois (questions de 18 et 24 mois). `apps/frontend/src/lib/depistage.ts`.
- [x] **Enfant en danger : retiré** (Gerson, 4 décembre : la maltraitance est laissée de côté). Les tables de `sql/12_garderie_protection.sql` restent dans la base, inutilisées.
- [x] **Application hors connexion**, en commençant par les écrans de la garderie. Fait le 2 décembre : une page déjà ouverte avec le réseau se rouvre sans réseau ; les arrivées, mesures et dépistages attendent le retour du réseau puis partent seuls ; un bandeau indique les actions en attente. Un signalement de problème demande le réseau : sans réseau, l'écran donne le numéro des parents, puis ceux des secours.
- [x] **Essai sur un vrai téléphone Android** : carte imprimée scannée à l'arrivée en garderie. Fait le 2 décembre, ça marche.

### Voix et langues (NLP)
- [x] **Vocal du déparasitage et rappel de la vitamine A.** Audios générés le 4 décembre ; la base envoie maintenant `rappel_deparasitage` et `rappel_vitamine_a` (avec le prénom de l'enfant) au lieu de l'annonce de campagne (`apps/backend/app/catalogue.py`). Reste l'essai complet après le déploiement.
- [x] **Voix des 7 centres de santé.** Fait le 4 décembre : audios générés et écoutés pour les 7 centres (Djidjolé avec la voix « Dzidzolé ») ; les 7 centres sont proposés à l'inscription, avec leurs quartiers ; plus de Bè-Kpota mis par défaut quand le centre n'est pas reconnu.
- [ ] **Centre créé par le pilotage** (pour le pilote) : son nom n'a pas d'audio, donc ses rappels « veille » et « jour J » ne partent pas (jamais avec le nom d'un autre centre) ; à l'inscription, l'agent tape le quartier. Pour qu'il ait sa voix : une ligne dans `prononciation.json`, puis relancer la génération. Voix fabriquée à la demande mise de côté dans `_archive/voix_dynamique/`.
- [x] **Nouveaux textes traduits et générés** (4 décembre) : nutrition par âge, annonces polio, paludisme et chaleur, appel vocal automatique, consentement, vitamine A. `appel_menu` généré le 7 décembre (`voix/audio/messages/appel_menu.ogg`) : reste à vérifier à l'écoute que les chiffres 1, 2, 3 sont bien dits.
  - Reste `nutrition_suivi` (« Avez-vous pu le faire ? ») : pas encore d'audio, la règle R14 reste coupée.
  - `orientation` : 10 audios gardés mais plus envoyés depuis le 4 décembre (les anciens vocaux d'orientation restent écoutables dans le journal).
  - `consentement` : joué à l'inscription, dans l'encadré « Accord de la mère » (9 décembre), jamais envoyé sur WhatsApp.
- [ ] **Assistant WhatsApp qui répond en vocal aux questions fréquentes** (dossier), avec Cherif. Uniquement à partir de réponses validées par Gerson ; toute question médicale sérieuse va à l'agent.
- [ ] **Inscription par la famille sur WhatsApp, en vocal** (dossier), avec Blaise : comprendre le prénom, la date de naissance et le centre dits par la mère ; un agent valide ensuite.

### Coordination
- [ ] Choisir avec l'équipe, pour chaque point **(dossier)**, s'il est construit, montré en maquette ou présenté comme étape du pilote.
- [ ] Préparer le pitch de 5 minutes et la démonstration en direct ; répétition générale avec toute l'équipe.
- [x] Supprimer la phrase isolée à la fin du plan du prototype (« le frontend ne lit pas directement cette table… »). Fait le 9 décembre.

- [x] **Mise en ligne le 2 décembre** : scripts `10` à `13` exécutés sur Supabase, version déployée sur Vercel et Render.
- [x] **Ordre corrigé le 2 décembre** : `sql/14_accord_secours.sql` exécuté, version déployée (parents d'abord, secours avec leur accord). Remplacé le 4 décembre par la règle validée par Gerson : en urgence vitale, les secours d'abord.
- [x] **Bug corrigé le 2 décembre** : un enfant inscrit par une éducatrice n'était pas rattaché à sa garderie, et disparaissait de son écran au rechargement. `sql/10_garderie.sql` rattache aussi les enfants déjà inscrits.
- [x] **Fusion du travail de Cherif dans master (4 décembre)** : sécurité, journal, districts, alertes, doublons, annonces, carte, spécialiste, courbes OMS, nutrition (mère relais retirée ensuite). Mise en ligne : `cd scripts && npm run db:4dec` (ordre et contrôles dans `sql/README.md`), puis déploiement du backend (Render) et de l'application (Vercel).

## 5. Blaise : applications, WhatsApp, appels vocaux

- [x] **Vérifier l'envoi WhatsApp en premier.** WhatsApp n'envoie un vocal qu'à une mère qui a écrit dans les dernières 24 heures, et un modèle de message approuvé ne peut pas contenir d'audio. Prévoir un modèle texte approuvé (« Votre centre de santé vous a laissé un message, touchez pour l'écouter ») : quand la mère répond, le vocal part. Demander l'approbation tôt.
  - Fait le 5 décembre : le webhook note chaque message reçu (`sql/27_fenetre_whatsapp.sql`) ; fenêtre fermée, le backend envoie le modèle `WHATSAPP_MODELE_INVITATION` et le vocal part dès que la mère répond ; erreur 131047 de Meta rattrapée par le modèle. Détail dans `apps/backend/README.md` et `apps/docs/02-whatsapp-meta.md`.
  - Reste : créer le modèle dans WhatsApp Manager et attendre son approbation par Meta.
- [ ] **Brancher le vrai numéro WhatsApp de Meta** sur le backend (Render), avec les seuls numéros de l'équipe autorisés ; essai complet : vocal reçu, réponse 1 et réponse 2.
  - 5 décembre : application Meta créée, numéro de test actif, modèle `hello_world` reçu sur un téléphone togolais. Reste : variables sur Render, webhook, vrai numéro, essai complet.
- [ ] **Appel vocal automatique** pour les mères sans WhatsApp : le téléphone sonne, réponse au clavier 1, 2 ou 3. Vérifier quel fournisseur joint bien les numéros togolais.
- [x] **Relance par appel vocal** si le vocal WhatsApp n'a pas été écouté (dossier).
  - Fait le 5 décembre avec les appels WhatsApp de Meta (Cloud API Calling) : demande d'autorisation à la famille, appel entre 8 h et 19 h, vocal lu deux fois quand elle décroche, résultat dans `messages.call_status` (`sql/29_relance_appel.sql`, `apps/backend/app/relance.py`).
  - Reste l'essai réel : impossible avec le numéro de test américain ; il faut le vrai numéro et une limite d'envoi Meta d'au moins 2 000 destinataires par jour.
- [x] **Vocaux du pilotage vers les mères.** Enregistrer dans l'application (démarrer, arrêter, minuteur, pré-écoute, recommencer, supprimer) ; brouillon validé par une deuxième personne ; ciblage par zone et tranche d'âge ; confirmation avec le nombre de familles ; journal des diffusions. Le backend convertit l'enregistrement (WebM/Opus) en OGG/Opus. Fait le 6 décembre (`sql/33_annonces_enregistrees.sql`, `apps/backend/app/audio.py`, page Annonces vocales).
- [x] **Retours des mères par boutons** : « J'ai compris », « J'ai une question », « J'ai besoin d'aide ». « J'ai besoin d'aide » va à l'agent du centre de la mère, jamais au pilotage.
  - Fait le 5 décembre : boutons après les vocaux adressés à une famille ; question et demande d'aide arrivent à l'agent du centre (alerte, filtre « Demandes des mères », carte dans le dossier, « Traitée » noté au journal) ; table `family_requests` lisible seulement par cet agent (`sql/28_retours_familles.sql`).
  - 9 décembre : liste fermée des vocaux qui ont ces boutons (`AVEC_RETOUR` dans `apps/backend/app/catalogue.py` et `apps/frontend/src/lib/voix.ts`) : rappels de vaccin, acte de naissance, pesée, croissance, dépistage, orientation, vitamine A, déparasitage, nutrition. **Pas de boutons** après la bienvenue (premier message, suivi du carnet en PDF), les réponses « je viens » / « empêchement », les annonces de masse (« 0 » pour se désabonner) ni les messages de l'appel vocal. « Vaccin manqué » garde ses boutons 1 / 2.
- [x] **Premier accès** : changement obligatoire du mot de passe provisoire. Fait le 6 décembre (`sql/30_premier_acces_double_auth.sql`). Mot de passe provisoire valable 72 heures.
- [x] **Mot de passe oublié** (9 décembre) : lien « Mot de passe oublié ? » sous le mot de passe, sur la page de connexion. La personne donne son adresse e-mail ; si un compte actif existe, elle reçoit un code à 6 chiffres (valable 15 minutes, API Gmail), puis choisit un nouveau mot de passe (même règle : 10 caractères, lettres et chiffres). La réponse est la même que le compte existe ou non. Code gardé en empreinte, 5 essais par code, 1 code par minute et 5 par heure pour un compte, 20 demandes par heure pour une adresse IP. Un mot de passe provisoire est remplacé du même coup ; la double authentification reste demandée. `sql/39_mot_de_passe_oublie.sql`, `apps/backend/app/mot_de_passe_oublie.py`, `/api/mot-de-passe-oublie`.
- [x] **Invitation par e-mail** : codée le 6 décembre ; **fonctionne depuis le 9 décembre avec l'API Gmail** (`GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, et `SMTP_UTILISATEUR` comme adresse d'expédition ; guide dans `apps/backend/README.md`). Le SMTP avec mot de passe d'application n'est plus utilisé : Gmail le refusait (erreur 535) et Render le bloque sur l'offre gratuite. Si un e-mail ne part pas, le compte est quand même créé et le pilotage transmet le mot de passe provisoire affiché à l'écran.
- [x] **Double authentification (2FA)** : obligatoire pour les trois rôles (pilotage, agent de santé, éducatrice). Supabase Auth gère le TOTP ; la base vérifie que la session l'a passée. Depuis le 7 décembre, les comptes existants et les trois comptes de démonstration suivent le même processus : QR code à scanner à la prochaine connexion, puis code à 6 chiffres. Depuis le 7 décembre également, une personne qui ne veut pas installer d'application d'authentification peut recevoir son code à 6 chiffres par e-mail (`sql/35_code_email_2fa.sql`), envoyé par l'API Gmail (fonctionne depuis le 9 décembre). `sql/34_double_auth_tous.sql` applique `parametres.double_auth_roles = 'pilotage,agent,educatrice'` et retire l'exemption `profiles.sans_double_auth`.
- [x] **Enfant reçu dans un autre centre** : accès au carnet par le scan, enregistré, et transfert du suivi entre centres. Fait le 6 décembre (`sql/31_acces_hors_centre.sql`) : accès de 12 heures avec un motif, noté au journal.
- [x] **Enfant inscrit par une garderie, puis vu au centre de santé** (9 décembre). Le suivi de santé commence au premier passage au centre :
  - l'agent scanne la carte : le dossier de la garderie s'ouvre (accès de 12 heures, noté au journal), sans nouveau dossier ;
  - il complète ce que la garderie ne note pas (vaccins déjà faits sur le carnet papier, acte de naissance, pesée), puis touche « Rattacher à mon centre » (`POST /app/enfants/{id}/transfert`, détail `rattachement` au journal) ;
  - la garderie garde la présence, les pesées et les dépistages ; l'enfant a un seul centre de suivi, l'historique des centres est dans le journal ;
  - avant le rattachement, pas de rappels de vaccin, de « vaccin manqué », d'acte de naissance, de croissance, de vitamine A ni de déparasitage (`sql/38_suivi_premier_passage.sql`) ; la bienvenue, la pesée du mois et les conseils de nutrition partent normalement ; après, les règles reprennent, sans « vaccin manqué » pour un vaccin dû avant le rattachement.
- [x] **Espace famille** ouvert par un lien WhatsApp, avec la courbe et l'historique (dossier). Fait le 6 décembre (`sql/32_espace_famille.sql`) : l'agent l'envoie depuis le carnet, ou la famille écrit « carnet » au numéro du projet. Lien de 30 jours, remplacé par le suivant.
- [x] **Réimpression de la carte** à partir du numéro de téléphone (dossier). Fait le 6 décembre : « Carte perdue » sur la page Scanner, recherche par numéro dans la liste des enfants ; chaque impression est notée au journal.
- [x] **Carnet en PDF envoyé après la bienvenue** (9 décembre) : juste après le vocal de bienvenue, la famille reçoit sur WhatsApp un PDF `carnet-<code>.pdf` (carte de suivi recto verso, calendrier des vaccins, prochain rendez-vous dans la légende). `apps/backend/app/cartes.py`, appelé par `envoi.py`. Vu sur un vrai téléphone (captures du 9 décembre, numéro de test de Meta).
- [x] **Pages légales pour Meta** (8 décembre) : `/confidentialite`, `/conditions` et `/suppression-donnees` avec un formulaire public de demande de suppression (`sql/36_demandes_suppression.sql`). Reste : vérifier que le script 36 est passé sur Supabase (section 9).
- [x] **Silence à l'inscription** (8 décembre) : le jour de l'inscription, la famille ne reçoit que la bienvenue ; les autres vocaux sont décalés au lendemain, à leur heure (`sql/37_silence_inscription.sql`), et le backend envoie toujours la bienvenue en premier, jamais la nuit pour les messages automatiques (`envoi.py`). Reste : vérifier que le script 37 est passé sur Supabase (section 9).
- [x] **Récapitulatif à 6 ans** pour l'entrée à l'école (dossier). Le contenu vient de Gerson. Page imprimable faite le 6 décembre (agent, à partir de 5 ans) : vaccins, croissance, dépistages. Contenu provisoire, à valider par Gerson.

## 6. Cherif : base, règles, tableau de bord, sécurité

- [x] **Corriger la faille des cinq fonctions SQL** (`sql/04_rules.sql`) : `demo_reset_child`, `demo_fast_forward`, `run_rules`, `ack_alert`, `resolve_alert`. Elles contournent les règles d'accès sans vérifier le rôle : une éducatrice connectée peut effacer les messages et les alertes de n'importe quel enfant. Et réexécuter le script 04 après le 06 les rouvre aux visiteurs non connectés. Ajouter la vérification du rôle et du centre dans chaque fonction, et couper les fonctions de démonstration en production. En attendant : toujours réexécuter le 06 après le 04.
  - Fait le 3 décembre : chaque fonction vérifie le rôle et le centre (agent de son centre, pilotage, serveur) ; `anon` ne peut plus les exécuter, même si l'on rejoue le 04 après le 06 ; les routes de démo du backend vérifient aussi l'agent. Démo coupée en production par `update parametres set valeur = 'false' where cle = 'demo_active';`. À exécuter sur Supabase : la mise en ligne du 4 décembre (`cd scripts && npm run db:4dec`, détail dans `sql/README.md`).
- [ ] **Audit de sécurité et test d'intrusion**, sur une copie de démonstration. Injection SQL : rien trouvé à la relecture du 2 décembre (le backend passe toujours les valeurs en paramètres) ; à confirmer avec sqlmap sur chaque route. Tester les règles d'accès avec chaque compte et avec la clé publique ; vérifier qu'aucune clé secrète n'est dans le navigateur ni dans git ; bloquer la connexion après plusieurs essais ratés ; conseiller de sécurité de Supabase, OWASP ZAP, `npm audit` et `pip-audit`. Écrire un court rapport : chaque faille et sa correction.
  - Fait le 3 décembre, sur une copie locale : rapport `docs/audit_securite_3dec.md` (10 failles corrigées, dont une traversée de chemin dans le relais `/api/backend`) ; règles d'accès testées avec chaque compte et la clé publique ; aucun secret dans git ; `npm audit` et `pip-audit` sans vulnérabilité ; connexion bloquée 15 minutes après 5 essais ratés (`sql/15_securite_connexion.sql`). Reste : sqlmap et OWASP ZAP sur une copie en ligne, conseiller de sécurité de Supabase (commandes dans le rapport).
- [x] **Journal des actions** : qui a inscrit, vacciné, pesé ou consulté quel dossier, et quand.
  - Fait le 3 décembre : table `journal_actions` (`sql/16_journal_actions.sql`), écrite par le backend à chaque action et à chaque ouverture d'un dossier ; ni modifiable ni effaçable ; onglet « Historique » du dossier pour l'agent ; les signalements d'enfant en danger ne sont plus lus par l'application (maltraitance laissée de côté, Gerson 4 décembre).
- [x] **Pilotage global (UNICEF + administration).**
  - Fait le 4 décembre : un seul rôle `pilotage`, sans `admin` séparé et sans pilotage par district. Il voit et gère toutes les zones, structures, comptes, annonces et alertes graves ; il crée les structures, les comptes d'agent et d'éducatrice et les autres comptes de pilotage.
  - `sql/26_pilotage_global.sql` fusionne les anciens comptes `admin` dans `pilotage`, puis `20_districts.sql` et `02_views.sql` sont rejoués. Les districts restent une étiquette géographique, jamais un filtre d'accès.
  - Confidentialité inchangée : le pilotage ne lit pas les dossiers nominatifs des enfants ; seule exception, la carte « Alertes graves » (prénom et téléphone des parents pour l'UNICEF).
  - Pour créer le deuxième compte de pilotage (validation des annonces à deux personnes) : se connecter avec le premier compte, aller dans **Comptes → Nouveau compte**, choisir le rôle **Pilotage national (UNICEF)**, saisir le nom et l'e-mail, sans structure. Le mot de passe provisoire s'affiche une seule fois. Alternative SQL : créer l'utilisateur dans **Supabase → Authentication → Users**, puis ajouter son profil :
    ```sql
    insert into public.profiles (id, full_name, role, email, active)
    select id, 'Compte pilotage 2', 'pilotage', email, true
      from auth.users where email = 'pilotage2@exemple.tg';
    ```
- [x] **Alertes lues depuis la table `alerts`**, filtrées par rôle et par centre, au lieu d'être recalculées dans le navigateur (`lib/regles.ts`).
  - Fait le 3 décembre : `sql/17_alertes_risque.sql` ; l'application lit la table `alerts` (règle de lecture par rôle et par centre) ; les alertes se ferment seules quand leur cause disparaît ; l'agent les prend en charge ou les résout depuis le dossier ; `lib/regles.ts` ne garde que les rappels d'agenda.
- [x] **Liste de l'agent classée par risque** (vue `v_child_risk`).
  - Fait le 3 décembre : vue `v_risque_enfants` (centre de l'agent) ; listes « À appeler en priorité » et « Enfants » classées par score, colonne « Risque ».
- [x] **Anti-doublon entre garderie et centre de santé** : reconnaître le même enfant (prénom, date de naissance, téléphone de la mère) et compléter le dossier existant. L'agent tranche en cas de doute ; l'éducatrice ne voit jamais cet écran. Si les deux numéros diffèrent, garder les deux.
  - Fait le 3 décembre : `sql/18_doublons.sql`, `apps/backend/app/doublons.py` ; les trois critères concordent : dossier existant complété ; doute : fenêtre « Cet enfant est peut-être déjà inscrit » à l'inscription par l'agent, et carte « Doublons à vérifier » sur son accueil (inscriptions faites par l'éducatrice) ; dossiers réunis dans le plus ancien, deux numéros gardés, ancienne carte QR valable.
  - **Faille relevée le 9 décembre, à corriger** : `dans_le_perimetre` (`doublons.py`) donne à l'agent, comme candidats, tous les enfants sans centre de santé, quelle que soit leur garderie ou leur district (prénom, date de naissance, sexe, garderie, 2 derniers chiffres du téléphone). Si les trois critères concordent, le dossier est même rattaché à son centre. Limiter les candidats aux garderies partenaires de son centre, ou à son district.
- [x] **Confidentialité des annonces** : ciblage calculé par le serveur, au moins une vingtaine de familles par envoi, aucune donnée d'enfant dans un message de masse, désabonnement (répondre « 0 »), une à deux annonces par semaine au plus, journal (qui a enregistré, qui a validé, quand, combien de familles).
  - Fait le 3 décembre : `sql/19_annonces.sql`, `apps/backend/app/annonces.py`, page Annonces vocales (brouillon, validation par une autre personne, journal, écoutes) ; réponse « 0 » dans le webhook et dans le téléphone simulé. La validation à deux personnes exige **deux comptes `pilotage`** (même rôle global, par exemple `unicef@...` et `admin@...`).
- [x] **Carte dans le tableau de bord** de pilotage.
  - Fait le 3 décembre : onglet « Carte » du tableau de bord (`components/carte-zones.tsx`, `sql/22_tableau_de_bord.sql`) : un cercle par zone, taille selon les enfants suivis, couleur selon l'indicateur choisi (Penta 3, abandon, sans acte, risque). Positions des quartiers approximatives, à vérifier.
- [x] **Tableau de bord** : dépistages réalisés, taux d'écoute des messages, export des données (dossier).
  - Fait le 3 décembre : cartes « Dépistages aux âges clés » et « Écoute des messages » (par type), bouton « Exporter » (CSV des chiffres agrégés, sans nom).
- [x] **Vérifier le rendez-vous chez le spécialiste** après un dépistage « à orienter » (dossier).
  - Fait le 3 décembre : `sql/21_specialiste.sql` et règle R12 de `run_rules` (alerte à l'agent 30 jours après, si le passage n'est pas noté) ; l'agent note le passage dans l'onglet Développement, l'alerte se ferme.
- [x] **Courbes « taille pour l'âge » et « poids pour la taille »** (dossier). Les tables existent déjà dans la base ; Gerson valide.
  - Fait les 3 et 4 décembre, refait d'après les fiches PCIME fournies par Gerson : quatre courbes OMS dans l'onglet Croissance (poids pour l'âge, taille pour l'âge, poids pour taille couchée/debout, IMC pour l'âge), de la naissance à 5 ans en valeurs du z, sept lignes colorées, cassures à 2 ans et à 87 cm, points reliés, lecture de l'OMS (position, interprétation, allure de la courbe). Tables OMS du poids pour la taille téléchargées sur who.int (`donnees_sante/README.md`). Reste à Gerson : relire les libellés de lecture et valider les seuils d'action du poids pour la taille.
- [x] **Rôle de mère relais : retiré** (décision de l'équipe, 4 décembre). Le rôle, la règle R4b, la page « Mes visites » et le compte de démo ont été supprimés ; `sql/24_retrait_mere_relais.sql` nettoie une base où l'ancien script aurait été exécuté.
- [x] **Conseil nutrition chaque semaine**, suivi de « Avez-vous pu le faire ? » (dossier) : la règle d'envoi. Textes de Gerson, voix de Jérôme.
  - Fait le 3 décembre : règles R13 (conseil par tranche d'âge, tous les 7 jours) et R14 (« Avez-vous pu le faire ? » 3 jours après, réponse 1 ou 2 notée).
  - 4 décembre : les 5 vocaux de nutrition existent ; R13 couvre les 5 tranches, coupée par défaut (`parametres.conseil_nutrition_actif`). R14 a son propre interrupteur (`parametres.suivi_nutrition_actif`), coupé tant que le vocal `nutrition_suivi` manque (Jérôme). Commandes pour activer : `sql/README.md`.
- [x] **Activité d'éveil chaque semaine : supprimée** (décision du 2 décembre). La règle R15, ses ids du catalogue et l'envoi de vidéos ont été retirés le 4 décembre, lors de la fusion dans master.

## 7. Gerson : contenus santé et terrain

Rien à coder : Gerson fournit les contenus et valide. Envoyez vos textes à Jérôme (voix) ou à la personne indiquée.

- [x] **Urgences à la garderie** : signes d'urgence vitale validés (4 décembre) ; en urgence vitale, les secours d'abord, puis les parents.
- [x] **Maltraitance** : laissée de côté (4 décembre).
- [x] **Questionnaire de dépistage** : questions, règle et âges validés, avec corrections (4 décembre).
- [x] **Relire les textes français** de `voix/catalogue_messages.xlsx` : Gerson a validé tous les textes le 9 décembre, y compris le consentement, le déparasitage, la vitamine A, les conseils de nutrition, les annonces et l'appel vocal automatique.
- [ ] **Réponses validées** pour l'assistant WhatsApp : les questions fréquentes des mères et la bonne réponse.
- [ ] **Courbes « taille pour l'âge » et « poids pour la taille »** : valider les seuils avec Cherif.
- [x] **Consentement des parents** (dossier) : fait le 9 décembre. Dans l'écran d'inscription, la mère écoute le vocal en éwé (environ 38 s), lit le texte français, puis une case obligatoire « La mère a donné son accord » bloque l'enregistrement. Le backend refuse l'inscription sans cet accord et remplit `guardians.consent_at` uniquement dans ce cas ; l'accord est noté dans le journal des actions. Aucun message WhatsApp supplémentaire n'est envoyé le jour de l'inscription. Texte validé par Gerson.
- [ ] **Récapitulatif à 6 ans** (dossier) : ce qu'il doit contenir.
- [ ] **Tests avec 5 à 10 mères** : préparer les questions et mener les entretiens, avec Jérôme pour l'éwé.
- [ ] **Relire la partie santé** du pitch de la finale.

## 8. Après la finale : le pilote

- [ ] Pilote de 3 mois à Lomé (un centre de santé et une garderie), puis extension rurale à Vo. Tous, Jérôme coordonne.
- [ ] Valider les questionnaires de dépistage (dont le M-CHAT-R/F) avec des pédiatres. Gerson.
- [ ] Partenariats avec les opérateurs (Yas, Moov) pour les appels vocaux. Jérôme.
- [ ] Conformité avec la loi togolaise de 2019 sur les données personnelles. Jérôme et Cherif.
- [ ] Connexion à Wezou et au système national d'information sanitaire. Cherif et Blaise.

## 9. Points ouverts relevés le 9 décembre

Vérification du code et des documents faite le 9 décembre. À traiter avant la finale.

- [ ] **Base Supabase : scripts 36 à 39.** Dans le SQL Editor :
  ```sql
  select to_regclass('public.demandes_suppression');                              -- null : exécuter sql/36_demandes_suppression.sql
  select tgname from pg_trigger where tgname = 'silence_inscription';             -- aucune ligne : exécuter sql/37_silence_inscription.sql
  select tgname from pg_trigger where tgname = 'suivi_premier_passage';           -- aucune ligne : exécuter sql/38_suivi_premier_passage.sql
  select to_regclass('public.reinitialisations_mdp');                             -- null : exécuter sql/39_mot_de_passe_oublie.sql
  ```
  Sans le 36, la page `/suppression-donnees` (exigée par Meta) n'enregistre rien. Sans le 37, la famille peut recevoir plusieurs vocaux le jour de l'inscription. Sans le 38, un enfant de garderie pas encore vu au centre reçoit des rappels de vaccin (et les rappels « veille » et « jour J » échouent, faute de centre). Sans le 39, « Mot de passe oublié ? » répond par une erreur.
- [x] **Lanceurs Node** (`scripts/package.json`) : 37, 38 et 39 ajoutés à `db:init` et `db:demo` ; `db:9dec` passe 37, 38 et 39.
- [x] **E-mail** : fonctionne depuis le 9 décembre avec l'API Gmail (section 5).
- [ ] **Anti-doublon** : candidats hors du périmètre de l'agent (section 6). Cherif.
- [ ] **WhatsApp réel** : la démo réelle utilise encore le numéro de test de Meta (+1 555…) et le modèle `hello_world`. À présenter comme « test Meta validé », pas comme numéro final, tant que le vrai numéro et le modèle approuvé manquent (section 5).
- [ ] **Voix** : `appel_menu` à écouter (section 4). `nutrition_suivi` : décision du 9 décembre, rien n'est supprimé ; la règle R14 reste coupée et se présente comme une étape du pilote. Les audios `orientation` sont gardés.
- [ ] **Supprimer un enfant** : aucun écran ne le permet, il faut passer par SQL. À décider : écran pour le pilotage (erreur d'inscription, doublon), ou procédure SQL documentée.
- [ ] **Lenteur à l'ouverture** : « Lecture des enfants : canceling statement due to statement timeout » vu le 9 décembre. Si l'erreur revient à chaque chargement, alléger la lecture des enfants ou les règles d'accès de la base (`sql/31_acces_hors_centre.sql` ajoute une recherche par ligne).
