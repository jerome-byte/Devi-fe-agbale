"""Réglages communs aux tests."""

import os

# Les tests ne dépendent pas de l'heure à laquelle on les lance : les messages automatiques
# (rappels, relances...) peuvent partir à toute heure. En production : 8 h - 19 h (config.py).
os.environ.setdefault("ENVOI_HEURE_DEBUT", "0")
os.environ.setdefault("ENVOI_HEURE_FIN", "24")
