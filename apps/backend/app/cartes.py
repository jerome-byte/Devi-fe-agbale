"""Carnet de l'enfant en PDF (carte recto, verso, calendrier), envoyé sur WhatsApp après la bienvenue.

Mêmes couleurs et même contenu que la carte imprimée (apps/frontend/src/app/carte/[id]/carte.tsx) :
le QR ne porte que l'identifiant de l'enfant. Police Noto Sans (OFL, ressources/) pour ɖ, ƒ, ẽ.
"""

import io
import logging
from dataclasses import dataclass
from datetime import date
from functools import cache
from pathlib import Path
from uuid import UUID

import psycopg
import segno
from PIL import Image, ImageDraw, ImageFont

from .whatsapp import ClientWhatsApp, ErreurWhatsApp

log = logging.getLogger("devi.cartes")

RESSOURCES = Path(__file__).parent / "ressources"

BLEU = "#13315d"
BLEU_CLAIR = "#183d73"
JAUNE = "#ffd236"
FOND = "#f3efe8"
ENCRE = "#1c1d1f"
GRIS = "#696a6e"
TRAIT = "#e4e1db"
STATUTS = {
    "fait": ("Fait", "#e3f3e8", "#1d7a3e"),
    "retard": ("En retard", "#fde8e6", "#b42318"),
    "a_venir": ("À venir", "#efede8", "#5b5c60"),
}
MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]


@dataclass
class Rendezvous:
    libelle: str
    date: date
    vaccins: str
    statut: str


@dataclass
class Enfant:
    id: UUID
    prenom: str
    sexe: str | None
    naissance: date
    centre: str | None
    rendezvous: list[Rendezvous]

    @property
    def code(self) -> str:
        return str(self.id)[:8].upper()

    @property
    def ne_le(self) -> str:
        return f"{'Née' if self.sexe == 'F' else 'Né'} le {date_courte(self.naissance)}"


def date_courte(d: date) -> str:
    return f"{d.day} {MOIS[d.month - 1]} {d.year}"


@cache
def police(taille: int, gras: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(RESSOURCES / ("NotoSans-Bold.ttf" if gras else "NotoSans-Regular.ttf")), taille)


@cache
def image(nom: str, taille: int, opacite: float = 1.0) -> Image.Image:
    img = Image.open(RESSOURCES / nom).convert("RGBA").resize((taille, taille), Image.LANCZOS)
    if opacite < 1:
        img.putalpha(img.getchannel("A").point(lambda a: int(a * opacite)))
    return img


def qr(contenu: str, taille: int) -> Image.Image:
    tampon = io.BytesIO()
    segno.make_qr(contenu, error="m").save(tampon, kind="png", scale=10, border=0, dark=ENCRE)
    return Image.open(tampon).convert("RGB").resize((taille, taille), Image.NEAREST)


def espace(d: ImageDraw.ImageDraw, xy: tuple[int, int], texte: str, f: ImageFont.FreeTypeFont, couleur: str, pas: int) -> int:
    """Texte espacé (majuscules de la carte). Renvoie la largeur dessinée."""
    x, y = xy
    for c in texte:
        d.text((x, y), c, font=f, fill=couleur)
        x += d.textlength(c, font=f) + pas
    return x - xy[0] - pas


def couper(d: ImageDraw.ImageDraw, texte: str, f: ImageFont.FreeTypeFont, largeur: int) -> list[str]:
    lignes, ligne = [], ""
    for mot in texte.split(" "):
        essai = f"{ligne} {mot}".strip()
        if ligne and d.textlength(essai, font=f) > largeur:
            lignes.append(ligne)
            ligne = mot
        else:
            ligne = essai
    return [*lignes, ligne]


def pdf(pages: list[Image.Image]) -> bytes:
    tampon = io.BytesIO()
    pages[0].save(tampon, format="PDF", save_all=True, append_images=pages[1:], resolution=150)
    return tampon.getvalue()


def dessiner_carte(e: Enfant) -> Image.Image:
    marge, l, h = 40, 1200, 757
    img = Image.new("RGB", (l + 2 * marge, h + 2 * marge), FOND)
    carte = Image.new("RGBA", (l, h), BLEU)
    filigrane = image("filigrane-clair.png", 640, 0.14)
    carte.alpha_composite(filigrane, ((l - 640) // 2, (h - 640) // 2))
    d = ImageDraw.Draw(carte)

    carte.alpha_composite(image("logo-marque-v2.png", 72), (56, 48))
    d.text((144, 84), "ɖevi ƒe agbalẽ", font=police(36, True), fill="white", anchor="lm")
    f = police(22, True)
    largeur = espace(ImageDraw.Draw(Image.new("RGB", (1, 1))), (0, 0), "CARTE DE SUIVI", f, JAUNE, 4)
    espace(d, (l - 56 - int(largeur), 70), "CARTE DE SUIVI", f, JAUNE, 4)

    cote = 300
    x, y = 56, h - 56 - cote - 40
    d.rounded_rectangle((x, y, x + cote + 40, y + cote + 40), radius=28, fill="white")
    carte.paste(qr(str(e.id), cote), (x + 20, y + 20))

    tx = x + cote + 40 + 48
    lignes = couper(d, e.prenom, police(64, True), l - tx - 56)[:2]
    ty = y + 40
    for ligne in lignes:
        d.text((tx, ty), ligne, font=police(64, True), fill="white")
        ty += 78
    d.text((tx, ty + 8), e.ne_le, font=police(30), fill="#cfd8e6")
    if e.centre:
        d.text((tx, ty + 52), e.centre, font=police(30), fill="#cfd8e6")
    espace(d, (tx, y + cote - 10), e.code, police(40, True), JAUNE, 8)

    masque = Image.new("L", (l, h), 0)
    ImageDraw.Draw(masque).rounded_rectangle((0, 0, l, h), radius=44, fill=255)
    img.paste(carte.convert("RGB"), (marge, marge), masque)
    return img


def dessiner_verso(e: Enfant) -> Image.Image:
    """Comme le verso imprimé : les rendez-vous sur deux colonnes, le centre et la consigne."""
    marge, l, h = 40, 1200, 757
    img = Image.new("RGB", (l + 2 * marge, h + 2 * marge), FOND)
    verso = Image.new("RGBA", (l, h), "white")
    verso.alpha_composite(image("filigrane-sombre.png", 640, 0.1), ((l - 640) // 2, (h - 640) // 2))
    d = ImageDraw.Draw(verso)
    espace(d, (56, 52), "RENDEZ-VOUS DE VACCINATION", police(22, True), GRIS, 4)

    par_colonne = (len(e.rendezvous) + 1) // 2
    largeur = (l - 2 * 56 - 64) // 2
    for i, r in enumerate(e.rendezvous):
        x = 56 + (i // par_colonne) * (largeur + 64)
        y = 120 + (i % par_colonne) * 78
        d.text((x, y + 36), r.libelle, font=police(30, True), fill=ENCRE, anchor="ls")
        d.text((x + largeur, y + 36), date_courte(r.date), font=police(30), fill=GRIS, anchor="rs")
        for tx in range(x, x + largeur, 14):
            d.line((tx, y + 54, tx + 6, y + 54), fill=TRAIT, width=2)

    note = " · ".join(
        x for x in (e.centre, "Montrez cette carte à chaque visite. Le code ne contient aucune donnée personnelle.") if x
    )
    ny = h - 56 - 36 * 2
    for ligne in couper(d, note, police(26), l - 112)[:2]:
        d.text((56, ny), ligne, font=police(26), fill=GRIS)
        ny += 36

    masque = Image.new("L", (l, h), 0)
    ImageDraw.Draw(masque).rounded_rectangle((0, 0, l, h), radius=44, fill=255)
    img.paste(verso.convert("RGB"), (marge, marge), masque)
    ImageDraw.Draw(img).rounded_rectangle((marge, marge, marge + l, marge + h), radius=44, outline=TRAIT, width=2)
    return img


def dessiner_carnet(e: Enfant) -> Image.Image:
    l, marge = 1200, 56
    col_age, col_date, col_vaccins, col_statut = marge, 290, 560, 1000
    f, fg = police(28), police(28, True)
    mesure = ImageDraw.Draw(Image.new("RGB", (1, 1)))
    lignes = [couper(mesure, r.vaccins, f, col_statut - col_vaccins - 30) for r in e.rendezvous]
    hauteurs = [max(84, 40 + 38 * len(v)) for v in lignes]
    entete, titres = 300, 70
    h = entete + titres + sum(hauteurs) + 150

    img = Image.new("RGBA", (l, h), "white")
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, l, entete), fill=BLEU)
    img.alpha_composite(image("logo-marque-v2.png", 64), (marge, 44))
    d.text((marge + 84, 76), "ɖevi ƒe agbalẽ", font=police(32, True), fill="white", anchor="lm")
    espace(d, (marge, 132), "CARNET DE VACCINATION", police(22, True), JAUNE, 4)
    d.text((marge, 166), e.prenom, font=police(48, True), fill="white")
    sous_titre = " · ".join(x for x in (e.ne_le, e.centre) if x)
    d.text((l - marge, 200), e.code, font=police(26, True), fill=JAUNE, anchor="rm")
    d.text((marge, 268), sous_titre, font=police(26), fill="#cfd8e6", anchor="ls")

    y = entete
    d.rectangle((0, y, l, y + titres), fill="#f6f4ef")
    for x, titre in ((col_age, "Âge"), (col_date, "Date"), (col_vaccins, "Vaccins"), (col_statut, "Statut")):
        d.text((x, y + titres // 2), titre, font=police(24, True), fill=GRIS, anchor="lm")
    y += titres

    for r, vaccins, hauteur in zip(e.rendezvous, lignes, hauteurs):
        milieu = y + hauteur // 2
        d.line((0, y, l, y), fill=TRAIT, width=2)
        d.text((col_age, milieu), r.libelle, font=fg, fill=ENCRE, anchor="lm")
        d.text((col_date, milieu), date_courte(r.date), font=f, fill=ENCRE, anchor="lm")
        vy = milieu - 19 * (len(vaccins) - 1)
        for ligne in vaccins:
            d.text((col_vaccins, vy), ligne, font=f, fill=ENCRE, anchor="lm")
            vy += 38
        texte, fond, encre = STATUTS[r.statut]
        lp = d.textlength(texte, font=police(24, True)) + 32
        d.rounded_rectangle((col_statut, milieu - 22, col_statut + lp, milieu + 22), radius=10, fill=fond)
        d.text((col_statut + 16, milieu), texte, font=police(24, True), fill=encre, anchor="lm")
        y += hauteur
    d.line((0, y, l, y), fill=TRAIT, width=2)

    d.text((marge, y + 56), "Montrez la carte de suivi à chaque visite au centre de santé.", font=f, fill=GRIS, anchor="lm")
    d.text((marge, y + 100), "Les rappels de vaccination arrivent sur ce numéro WhatsApp.", font=f, fill=GRIS, anchor="lm")
    return img.convert("RGB")


SQL_ENFANT = """
select c.id, c.first_name, c.sex, c.birth_date, h.name as centre
  from children c left join health_centers h on h.id = c.center_id where c.id = %s
"""

# Un rendez-vous par contact vaccinal, comme le calendrier de l'application.
SQL_RENDEZVOUS = """
select min(s.contact_label) as libelle, min(a.due_date) as date,
       string_agg(coalesce(s.short_name, s.label_fr), ', ' order by s.id) as vaccins,
       bool_and(a.status = 'done') as fait
  from appointments a join vaccine_schedule s on s.id = a.schedule_id
 where a.child_id = %s
 group by s.contact_no
 order by s.contact_no
"""


async def lire_enfant(conn, enfant_id: UUID) -> Enfant | None:
    c = await (await conn.execute(SQL_ENFANT, (enfant_id,))).fetchone()
    if c is None:
        return None
    aujourdhui = date.today()
    rendezvous = [
        Rendezvous(
            r["libelle"] or "",
            r["date"],
            r["vaccins"],
            "fait" if r["fait"] else "retard" if r["date"] < aujourdhui else "a_venir",
        )
        for r in await (await conn.execute(SQL_RENDEZVOUS, (enfant_id,))).fetchall()
    ]
    return Enfant(c["id"], c["first_name"], c["sex"], c["birth_date"], c["centre"], rendezvous)


def prochain(e: Enfant) -> Rendezvous | None:
    return next((r for r in e.rendezvous if r.statut != "fait"), None)


async def envoyer_carte_et_carnet(conn, client: ClientWhatsApp, enfant_id: UUID, telephone: str) -> None:
    """Un échec n'annule pas la bienvenue déjà partie : la boucle ne doit pas la renvoyer."""
    try:
        # Point de sauvegarde : une erreur de lecture ne doit pas annuler le statut « envoyé » de la bienvenue.
        async with conn.transaction():
            e = await lire_enfant(conn, enfant_id)
    except psycopg.Error as err:
        log.warning("carnet de l'enfant %s non lu : %s", enfant_id, err)
        return
    if e is None:
        return
    pages = [dessiner_carte(e)]
    if e.rendezvous:
        pages += [dessiner_verso(e), dessiner_carnet(e)]
    legende = f"Carnet de {e.prenom} : carte de suivi recto verso et calendrier des vaccins."
    suite = prochain(e)
    if suite:
        legende += f" Prochain rendez-vous : {date_courte(suite.date)} ({suite.libelle.lower()})."
    try:
        await client.envoyer_document(telephone, pdf(pages), f"carnet-{e.code}.pdf", legende)
    except ErreurWhatsApp as err:
        log.warning("carnet de l'enfant %s non envoyé : %s", enfant_id, err)
