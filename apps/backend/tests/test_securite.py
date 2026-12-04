"""Contrôles d'accès du backend (audit du 3 décembre) : chaque route vérifie qui agit sur quel enfant."""

import asyncio
from contextlib import asynccontextmanager
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app import main

ENFANT = uuid4()
AGENT, AUTRE_AGENT, EDUC = uuid4(), uuid4(), uuid4()

PROFILS = {
    AGENT: {"role": "agent", "center_id": 1, "daycare_id": None},
    AUTRE_AGENT: {"role": "agent", "center_id": 6, "daycare_id": None},
    EDUC: {"role": "educatrice", "center_id": None, "daycare_id": 1},
}


class _Curseur:
    def __init__(self, ligne):
        self.ligne = ligne

    async def fetchone(self):
        return self.ligne

    async def fetchall(self):
        return [self.ligne] if self.ligne else []


class _Connexion:
    """Base imitée : un enfant du centre 1, garderie 1 ; la démo active ou non."""

    def __init__(self, demo=True):
        self.demo = demo
        self.requetes: list[str] = []

    async def execute(self, sql, params=None):
        sql1 = " ".join(sql.split())
        self.requetes.append(sql1)
        if sql1.startswith("select demo_active()"):
            return _Curseur({"actif": self.demo})
        if "from children c left join daycares" in sql1:
            return _Curseur({"id": ENFANT, "first_name": "Ama", "center_id": 1, "daycare_id": 1, "centre_garderie": 1})
        if sql1.startswith("select role, center_id, daycare_id from profiles"):
            return _Curseur(PROFILS.get(params[0]))
        return _Curseur(None)

    @asynccontextmanager
    async def transaction(self):
        yield


def test_demo_refusee_a_l_educatrice_et_a_un_autre_centre():
    for utilisateur in (EDUC, AUTRE_AGENT):
        conn = _Connexion()
        with pytest.raises(HTTPException) as e:
            asyncio.run(main._demo_permise(conn, utilisateur, ENFANT))
        assert e.value.status_code == 403


def test_demo_permise_a_l_agent_du_centre():
    asyncio.run(main._demo_permise(_Connexion(), AGENT, ENFANT))


def test_demo_coupee_en_production():
    with pytest.raises(HTTPException) as e:
        asyncio.run(main._demo_permise(_Connexion(demo=False), AGENT, ENFANT))
    assert e.value.status_code == 403
    assert "désactivées" in e.value.detail


# ---------- Blocage de la connexion -------------------------------------------

from datetime import datetime, timedelta, timezone  # noqa: E402

from app.connexion import ECHECS_EMAIL, ECHECS_IP, FENETRE, etat_blocage  # noqa: E402

MAINTENANT = datetime(2026, 12, 3, 12, 0, tzinfo=timezone.utc)


def _compteurs(echecs_email=0, echecs_ip=0, il_y_a=timedelta(minutes=1)):
    dernier = MAINTENANT - il_y_a
    return {"echecs_email": echecs_email, "dernier_email": dernier if echecs_email else None,
            "echecs_ip": echecs_ip, "dernier_ip": dernier if echecs_ip else None}


def test_quatre_echecs_ne_bloquent_pas():
    e = etat_blocage(_compteurs(echecs_email=ECHECS_EMAIL - 1), MAINTENANT)
    assert not e["bloque"] and e["essais_restants"] == 1


def test_cinq_echecs_bloquent_quinze_minutes():
    e = etat_blocage(_compteurs(echecs_email=ECHECS_EMAIL), MAINTENANT)
    assert e["bloque"] and e["attendre_s"] == int((FENETRE - timedelta(minutes=1)).total_seconds())


def test_blocage_leve_apres_quinze_minutes():
    e = etat_blocage(_compteurs(echecs_email=ECHECS_EMAIL, il_y_a=FENETRE + timedelta(seconds=1)), MAINTENANT)
    assert not e["bloque"]


def test_trop_d_echecs_depuis_une_adresse_ip():
    assert etat_blocage(_compteurs(echecs_ip=ECHECS_IP), MAINTENANT)["bloque"]


# ---------- Annonces : confidentialité ----------------------------------------

from types import SimpleNamespace  # noqa: E402

from app.annonces import modele_de_masse  # noqa: E402
from app.reponses import Reponse, lire_evenements  # noqa: E402


def test_reponse_zero_desabonne():
    payload = {"entry": [{"changes": [{"value": {"messages": [{"from": "22890000009", "type": "text", "text": {"body": "0"}}]}}]}]}
    reponses, _ = lire_evenements(payload)
    assert reponses == [Reponse("22890000009", 0, None)]


def test_annonce_de_masse_sans_donnee_d_enfant():
    catalogue = SimpleNamespace(messages={
        "annonce_vaccination": {"categorie": "Annonce", "variables": []},
        "rappel_veille": {"categorie": "Vaccination", "variables": ["centre", "prenom"]},
        "faux": {"categorie": "Annonce", "variables": ["prenom"]},
    })
    assert modele_de_masse(catalogue, "annonce_vaccination")
    for modele in ("rappel_veille", "faux", "inconnu"):
        with pytest.raises(HTTPException) as e:
            modele_de_masse(catalogue, modele)
        assert e.value.status_code == 422
