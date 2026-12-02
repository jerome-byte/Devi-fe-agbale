---
title: devi fe agbale voix ewe
emoji: 🗣️
colorFrom: green
colorTo: yellow
sdk: docker
app_port: 7860
pinned: false
license: cc-by-nc-4.0
---

# Service de voix éwé — ɖevi ƒe agbalẽ

Ce petit service fabrique les messages vocaux avec **le vrai prénom de l'enfant et le vrai nom
de son centre**, au moment de l'envoi. Il utilise la même voix et les mêmes réglages que
`voix/02_generation_audios.ipynb` (modèle `facebook/mms-tts-ewe`, licence CC-BY-NC 4.0 :
usage non commercial).

Le backend (Render) lui envoie un texte éwé déjà prêt : prénom et centre remplacés, lettres
c, j, q déjà converties (`apps/backend/app/phonetique.py`). Le service renvoie un fichier
OGG/Opus, le format des vocaux WhatsApp.

## Mise en ligne (une seule fois, par Jérôme)

1. Sur huggingface.co, créer un **Space** : SDK **Docker**, matériel **CPU basic** (gratuit),
   visibilité **publique** (le code ne contient aucun secret ; sans le jeton, le service refuse
   toute demande).
2. Y déposer les 4 fichiers de ce dossier : `README.md`, `Dockerfile`, `requirements.txt`, `app.py`.
3. Dans *Settings → Variables and secrets*, ajouter le secret **`VOIX_TOKEN`** : une longue
   phrase au hasard. Ne jamais la mettre dans git.
4. Attendre la fin de la construction (quelques minutes), puis noter l'adresse du service :
   `https://<compte>-<nom-du-space>.hf.space`.
5. Sur Render (backend), ajouter deux variables d'environnement :
   - `VOIX_SERVICE_URL` = l'adresse du service ;
   - `VOIX_SERVICE_TOKEN` = le même secret que `VOIX_TOKEN`.

## Vérifier

```bash
curl -X POST "$VOIX_SERVICE_URL/synthese" \
  -H "x-voix-token: $VOIX_SERVICE_TOKEN" -H "Content-Type: application/json" \
  -d '{"texte": "Woèzɔnlo, Kɔssi."}' --output essai.ogg
```

## À savoir

- Le Space gratuit se met en veille après un temps sans appel : le premier message peut
  prendre une à deux minutes. Ouvrir l'adresse du service avant une démonstration le réveille.
- Le backend garde chaque audio fabriqué : un même message pour le même enfant n'est
  fabriqué qu'une fois.
- Si le service ne répond pas, le backend utilise les audios déjà générés quand ils existent
  (les 10 prénoms et les centres de la démo).
