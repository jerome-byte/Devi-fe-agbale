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
- **Garderie : les parents d'abord.** En cas de problème, l'éducatrice appelle d'abord les parents, ou leur envoie un vocal qu'elle enregistre. L'agent de santé n'est alerté que si les parents ne répondent pas, s'ils sont d'accord pour l'évacuation de l'enfant vers le centre de santé, ou si le problème continue.
- **Urgence médicale** : si la vie de l'enfant est en danger (il ne respire plus, fait des convulsions ou perd connaissance), l'éducatrice appelle d'abord les secours, puis les parents. Dans tous les autres cas, les parents d'abord.
- **Suspicion de maltraitance** : elle passe par les parents ; si c'est grave, elle va directement au signalement confidentiel aux services de protection de l'enfance.
- **L'éducatrice voit le téléphone des parents**, pour pouvoir les appeler. Elle ne voit jamais les vaccins ni l'acte de naissance.
- **Dépistage « à orienter »** : le résultat est enregistré dans la base et une alerte part vers les parents.

## 3. À faire en premier (cette semaine)

1. **Cherif** : corriger la faille des cinq fonctions SQL (voir sa partie). Le jury utilise les comptes de démo.
2. **Blaise** : vérifier comment part l'envoi WhatsApp et demander tout de suite l'approbation du modèle de message à Meta. Le délai ne dépend pas de nous.
3. **Blaise** : brancher le vrai numéro WhatsApp de Meta.
4. **Gerson** : donner les signes d'urgence et le délai avant d'alerter l'agent, pour que Jérôme puisse construire l'écran « Signaler un problème ».

## 4. Jérôme : garderie, voix et langues

### Garderie
- [ ] **Prévenir d'abord les parents.** Bouton « Signaler un problème » sur la fiche de l'enfant ; boutons « Appeler les parents » et « Envoyer un vocal » ; suivi de la chaîne à l'écran (parents prévenus, réponse reçue, agent alerté) ; cas d'urgence (secours d'abord). Les signes d'urgence et le délai viennent de Gerson.
  - Fait le 2 décembre : le bouton, l'urgence vitale (appel du 118, sapeurs-pompiers, ou du 8200, numéro vert : numéros confirmés le 2 décembre), l'appel des parents, leur réponse, l'alerte à l'agent du centre (carte « Signalements des garderies » sur son tableau de bord) et la clôture. Table `daycare_incidents` (`sql/10_garderie.sql`).
  - Reste : « Envoyer un vocal » (même chaîne audio que les vocaux du pilotage), et les signes d'urgence et le délai de Gerson.
- [x] **Afficher le téléphone des parents à l'éducatrice**, et toujours jamais les vaccins ni l'acte de naissance, y compris dans la base.
  - Fait le 2 décembre : bouton « Appeler les parents » en haut de la fiche, numéro dans la liste des enfants.
  - Fait le 2 décembre : la base ne laisse plus l'éducatrice lire les vaccins, les messages, les alertes qui ne lui sont pas destinées, ni l'acte de naissance (vue `v_actes_naissance`, réservée à l'agent). Règles dans `sql/10_garderie.sql` (vaccins, messages, alertes), `sql/11_acte_naissance.sql` (acte, à exécuter après le déploiement) et `sql/06_securite_roles.sql`.
- [x] **Présences dans la base.** Fait le 2 décembre : table `attendances`, enregistrée par le backend ; l'arrivée reste après une déconnexion et se voit sur tous les appareils.
- [x] **Dépistage partagé avec les parents.** Fait le 2 décembre : table `screenings` ; « À orienter » envoie le vocal d'orientation aux parents dans la même opération.
- [ ] **Maquette du questionnaire de dépistage.** Aujourd'hui l'éducatrice n'a que deux boutons, sans aucune question. Les questions par âge viennent de Gerson.
- [ ] **Signalement d'un enfant en danger** (dossier). Un geste depuis l'application, transmis de façon confidentielle aux services de protection, invisible pour la famille et les autres utilisateurs. Le circuit (qui reçoit le signalement) vient de Gerson.
- [ ] **Application hors connexion**, en commençant par les écrans de la garderie : les garderies sont dans des marchés, où le réseau est faible.
- [ ] **Essai sur un vrai téléphone Android** : carte imprimée scannée à l'arrivée en garderie. Blaise aide pour l'installation.

### Voix et langues (NLP)
- [ ] **Vocal du déparasitage.** Enregistrer l'audio, l'ajouter à `catalogue_messages.xlsx` et à `prononciation.json`, relancer `02_generation_audios.ipynb`, `npm run audio:sync`, ajouter `DEPARASITAGE` dans `apps/backend/app/catalogue.py`, redéployer, puis essai complet.
- [ ] **Voix des 7 centres de santé** (2 sur 7 aujourd'hui) : Hanoukopé, Adidogomé, Agoè, Djidjolé, Baguida. Écouter chaque nom (accents é/è), puis retirer la valeur par défaut codée en dur.
- [ ] **Audios pour les autres équipes** : vocal de la garderie vers les parents, conseils de nutrition, annonces du pilotage, appel vocal automatique. Les textes viennent de Gerson.
- [ ] **3 vidéos d'éveil** en éwé : voix et montage. Le scénario et les activités viennent de Gerson.
- [ ] **Assistant WhatsApp qui répond en vocal aux questions fréquentes** (dossier), avec Cherif. Uniquement à partir de réponses validées par Gerson ; toute question médicale sérieuse va à l'agent.
- [ ] **Inscription par la famille sur WhatsApp, en vocal** (dossier), avec Blaise : comprendre le prénom, la date de naissance et le centre dits par la mère ; un agent valide ensuite.

### Coordination
- [ ] Choisir avec l'équipe, pour chaque point **(dossier)**, s'il est construit, montré en maquette ou présenté comme étape du pilote.
- [ ] Préparer le pitch de 5 minutes et la démonstration en direct ; répétition générale avec toute l'équipe.
- [ ] Supprimer la phrase isolée à la fin du plan du prototype (« le frontend ne lit pas directement cette table… »).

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

- [ ] **Corriger la faille des cinq fonctions SQL** (`sql/04_rules.sql`) : `demo_reset_child`, `demo_fast_forward`, `run_rules`, `ack_alert`, `resolve_alert`. Elles contournent les règles d'accès sans vérifier le rôle : une éducatrice connectée peut effacer les messages et les alertes de n'importe quel enfant. Et réexécuter le script 04 après le 06 les rouvre aux visiteurs non connectés. Ajouter la vérification du rôle et du centre dans chaque fonction, et couper les fonctions de démonstration en production. En attendant : toujours réexécuter le 06 après le 04.
- [ ] **Audit de sécurité et test d'intrusion**, sur une copie de démonstration. Injection SQL : rien trouvé à la relecture du 2 décembre (le backend passe toujours les valeurs en paramètres) ; à confirmer avec sqlmap sur chaque route. Tester les règles d'accès avec chaque compte et avec la clé publique ; vérifier qu'aucune clé secrète n'est dans le navigateur ni dans git ; bloquer la connexion après plusieurs essais ratés ; conseiller de sécurité de Supabase, OWASP ZAP, `npm audit` et `pip-audit`. Écrire un court rapport : chaque faille et sa correction.
- [ ] **Journal des actions** : qui a inscrit, vacciné, pesé ou consulté quel dossier, et quand.
- [ ] **Plusieurs districts et plusieurs administrateurs.**
- [ ] **Alertes lues depuis la table `alerts`**, filtrées par rôle et par centre, au lieu d'être recalculées dans le navigateur (`lib/regles.ts`).
- [ ] **Liste de l'agent classée par risque** (vue `v_child_risk`).
- [ ] **Anti-doublon entre garderie et centre de santé** : reconnaître le même enfant (prénom, date de naissance, téléphone de la mère) et compléter le dossier existant. L'agent tranche en cas de doute ; l'éducatrice ne voit jamais cet écran. Si les deux numéros diffèrent, garder les deux.
- [ ] **Confidentialité des annonces** : ciblage calculé par le serveur, au moins une vingtaine de familles par envoi, aucune donnée d'enfant dans un message de masse, désabonnement (répondre « 0 »), une à deux annonces par semaine au plus, journal (qui a enregistré, qui a validé, quand, combien de familles).
- [ ] **Carte dans le tableau de bord** de pilotage.
- [ ] **Tableau de bord** : dépistages réalisés, taux d'écoute des messages, export des données (dossier).
- [ ] **Vérifier le rendez-vous chez le spécialiste** après un dépistage « à orienter » (dossier).
- [ ] **Courbes « taille pour l'âge » et « poids pour la taille »** (dossier). Les tables existent déjà dans la base ; Gerson valide.
- [ ] **Rôle de mère relais**, qui reçoit l'alerte à 7 jours (dossier), avec Blaise pour l'écran.
- [ ] **Conseil nutrition chaque semaine**, suivi de « Avez-vous pu le faire ? » (dossier) : la règle d'envoi. Textes de Gerson, voix de Jérôme.
- [ ] **Activité d'éveil chaque semaine**, en vocal ou en courte vidéo selon l'âge de l'enfant (dossier) : la règle d'envoi. Activités de Gerson, voix et vidéos de Jérôme.

## 7. Gerson : contenus santé et terrain

Rien à coder : Gerson fournit les contenus et valide. Envoyez vos textes à Jérôme (voix) ou à la personne indiquée.

- [ ] **Urgences à la garderie** : la liste des signes qui imposent d'appeler les secours d'abord, et le délai avant d'alerter l'agent si les parents ne répondent pas. Pour Jérôme, en priorité. Les numéros sont confirmés (118 sapeurs-pompiers, 8200 numéro vert) ; il reste les signes et le délai.
- [ ] **Signalement d'un enfant en danger** : qui doit recevoir le signalement (services sociaux, protection de l'enfance, ligne Allô 1011) et ce que l'éducatrice doit noter. Pour Jérôme.
- [ ] **Questionnaire de dépistage** : les questions simples par âge clé (9 mois, 18 mois, 24-30 mois, 3-4 ans) sur la motricité, le langage, l'audition, la vision et l'interaction sociale, avec des formulations bienveillantes. Pour la maquette de Jérôme.
- [ ] **Textes des messages** à valider : vocal de la garderie vers les parents, conseils de nutrition par âge (aliments locaux), déparasitage, exemples d'annonces du pilotage (polio, vitamine A, paludisme, chaleur).
- [ ] **Scénario des 3 vidéos d'éveil** : activités de 5 minutes adaptées à l'âge.
- [ ] **Réponses validées** pour l'assistant WhatsApp : les questions fréquentes des mères et la bonne réponse.
- [ ] **Courbes « taille pour l'âge » et « poids pour la taille »** : valider les seuils avec Cherif.
- [ ] **Consentement des parents** (dossier) : le texte à expliquer à l'oral (ce qu'on enregistre, pourquoi, leurs droits : consulter, corriger, supprimer). Jérôme l'enregistre en éwé.
- [ ] **Récapitulatif à 6 ans** (dossier) : ce qu'il doit contenir.
- [ ] **Tests avec 5 à 10 mères** : préparer les questions et mener les entretiens, avec Jérôme pour l'éwé.
- [ ] **Relire la partie santé** du pitch de la finale.

## 8. Après la finale : le pilote

- [ ] Pilote de 3 mois à Lomé (un centre de santé et une garderie), puis extension rurale à Vo. Tous, Jérôme coordonne.
- [ ] Valider les questionnaires de dépistage (dont le M-CHAT-R/F) avec des pédiatres. Gerson.
- [ ] Partenariats avec les opérateurs (Yas, Moov) pour les appels vocaux. Jérôme.
- [ ] Conformité avec la loi togolaise de 2019 sur les données personnelles. Jérôme et Cherif.
- [ ] Connexion à Wezou et au système national d'information sanitaire. Cherif et Blaise.
