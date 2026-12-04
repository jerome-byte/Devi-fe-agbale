export type Role = "agent" | "educatrice" | "pilotage";

/** Les 7 centres qui ont leurs audios (voix/prononciation.json, index des messages). */
export type CentreId = "sylvanus_olympio" | "be_kpota" | "hanoukope" | "adidogome" | "agoe" | "djidjole" | "baguida";

export type Langue = "ewe" | "mina" | "kabiye" | "francais";

export type Sexe = "F" | "M";

export type Pesee = {
  date: string; // ISO yyyy-mm-dd
  poidsKg: number;
  tailleCm?: number; // couché avant 2 ans, debout après
  lieu: "centre" | "garderie";
};

export type Reponse = {
  date: string;
  choix: "vient" | "empechement";
  traitee?: boolean;
};

export type Enfant = {
  id: string; // identifiant porté par le QR, sans donnée personnelle
  prenom: string;
  nom: string;
  sexe: Sexe;
  naissance: string;
  mere: { nom: string; telephone: string };
  langue: Langue;
  /** null : centre sans audio (créé par le pilotage) ; son nom est dans centreNom. */
  centre: CentreId | null;
  centreNom?: string; // nom de la structure (centre créé par le pilotage, sans audio propre)
  quartier: string;
  garderie: string | null;
  acteNaissance: boolean;
  inscritLe: string;
  vaccins: Record<string, string>; // doseId -> date d'administration
  pesees: Pesee[];
  reponses: Reponse[];
  presences: string[]; // dates de présence à la garderie
  depistages: Record<string, "ok" | "a_surveiller" | "a_orienter">; // age clé -> résultat
  demo?: boolean; // enfant mis en avant pour le parcours de démonstration
};

export type MessageEnvoye = {
  id: string;
  messageId: string; // id du catalogue (index_messages.json)
  enfantId: string | null;
  date: string; // ISO date-heure
  statut: "envoye" | "ecoute" | "repondu";
  reponse?: "1" | "2";
  cible?: string; // pour les annonces
  nbFamilles?: number;
  origine: "famille" | "systeme";
  /** Message préparé dans le navigateur (annonce, orientation) : rien n'est encore parti
   *  vers WhatsApp. Le journal l'affiche comme « démo » et non comme « envoyé ». */
  local?: boolean;
};

export type TypeProbleme = "fievre" | "chute" | "digestif" | "alimentation" | "respiration" | "comportement" | "autre";

/** Problème signalé par l'éducatrice, et la chaîne qui suit (secours, parents, agent). */
export type Signalement = {
  id: string;
  enfantId: string;
  garderie: string | null;
  type: TypeProbleme;
  note: string | null;
  dangerVital: boolean;
  secoursAppelesLe: string | null;
  parentsPrevenusLe: string | null;
  canalParents: "appel" | "vocal" | null;
  reponseParents: "viennent" | "secours" | "evacuation" | "pas_de_reponse" | null;
  reponseLe: string | null;
  /** Cas grave : l'UNICEF (pilotage) est alerté, puis le marque pris en charge. */
  unicefAlerteLe: string | null;
  unicefVuLe: string | null;
  /** Copiés pour l'UNICEF au moment de l'alerte (il ne lit pas le dossier de l'enfant). */
  prenomEnfant: string | null;
  telephoneParents: string | null;
  closLe: string | null;
  creeLe: string;
};

/** Signalement d'un enfant en danger, transmis à l'UNICEF (lisible par le pilotage seulement). */
export type AlerteProtection = {
  id: string;
  categorie: "violence_physique" | "negligence" | "violence_sexuelle" | "exploitation" | "autre";
  note: string | null;
  appel1011: boolean;
  prenomEnfant: string | null;
  telephoneParents: string | null;
  garderie: string | null;
  creeLe: string;
  vuLe: string | null;
};

export type Session = {
  role: Role;
  nom: string;
  fonction: string;
  lieu: string;
};
