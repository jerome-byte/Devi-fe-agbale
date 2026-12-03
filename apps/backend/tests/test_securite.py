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
