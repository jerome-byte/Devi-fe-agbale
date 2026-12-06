"""Configuration lue dans les variables d'environnement (ou le fichier .env)."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

# apps/backend/app/config.py -> racine du dépôt (contient voix/ et donnees_sante/)
RACINE_DEPOT = Path(__file__).resolve().parents[3]


def chiffres(telephone: str) -> str:
    """Numéro réduit à ses chiffres, au format attendu par WhatsApp (ex. 22890000000)."""
    return "".join(c for c in telephone if c.isdigit())


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str

    whatsapp_mode: Literal["simulation", "live"] = "simulation"
    whatsapp_token: str = ""
    whatsapp_phone_number_id: str = ""
    whatsapp_app_secret: str = ""
    whatsapp_verify_token: str = ""
    whatsapp_api_version: str = "v21.0"
    # Modèle texte approuvé par Meta, envoyé quand la fenêtre de 24 h est fermée.
    # Vide : pas de gestion de la fenêtre, le vocal part directement (numéro de test, démo).
    whatsapp_modele_invitation: str = ""
    whatsapp_modele_langue: str = "fr"

    destinataires_autorises: str = ""
    admin_token: str = ""

    # Création des comptes par le pilotage (apps/backend/app/comptes.py).
    # Clé d'administration Supabase : uniquement ici, jamais dans l'application.
    supabase_url: str = ""
    supabase_service_role_key: str = ""

    voix_racine: Path = RACINE_DEPOT
    envoi_intervalle_s: int = 30
    regles_intervalle_s: int = 0
    # Un rappel prévu il y a plus longtemps n'est plus envoyé (une « veille » envoyée le surlendemain n'a pas de sens).
    retard_max_h: int = 24
    tentatives_max: int = 3

    # Relance par appel WhatsApp d'un vocal non écouté. 0 : désactivée.
    relance_appel_delai_h: int = 0
    relance_intervalle_s: int = 300
    # Heures d'appel, heure de Lomé (UTC) : de 8 h à 19 h.
    appel_heure_debut: int = 8
    appel_heure_fin: int = 19
    appels_simultanes_max: int = 3
    # Serveurs STUN séparés par des virgules : le backend découvre son adresse publique.
    appel_stun: str = "stun:stun.l.google.com:19302"
    appel_permission_texte: str = (
        "Votre centre de santé pourra vous appeler sur WhatsApp "
        "pour vous lire un message important que vous n'avez pas encore écouté."
    )

    @property
    def simulation(self) -> bool:
        return self.whatsapp_mode == "simulation"

    @property
    def serveurs_stun(self) -> list[str]:
        return [u.strip() for u in self.appel_stun.split(",") if u.strip()]

    @property
    def liste_autorises(self) -> list[str] | None:
        numeros = [chiffres(n) for n in self.destinataires_autorises.split(",")]
        numeros = [n for n in numeros if n]
        return numeros or None

    @property
    def filtre_destinataires(self) -> list[str] | None:
        """Numéros à qui l'on envoie. En simulation, rien ne part vraiment : tous les messages
        sont « envoyés » et s'affichent dans le téléphone simulé de l'application. La liste
        DESTINATAIRES_AUTORISES ne s'applique qu'avec le vrai WhatsApp (mode live)."""
        return None if self.simulation else self.liste_autorises

    def verifier(self) -> None:
        if self.whatsapp_mode == "live":
            manquants = [
                nom
                for nom in ("whatsapp_token", "whatsapp_phone_number_id", "whatsapp_app_secret", "whatsapp_verify_token")
                if not getattr(self, nom)
            ]
            if manquants:
                raise RuntimeError(f"Mode live : variables manquantes {', '.join(m.upper() for m in manquants)}")
        if self.relance_appel_delai_h > 0 and self.simulation:
            raise RuntimeError("RELANCE_APPEL_DELAI_H exige WHATSAPP_MODE=live : la simulation ne passe pas d'appel")


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
