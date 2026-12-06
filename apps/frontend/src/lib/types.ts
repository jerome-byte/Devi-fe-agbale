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

/** Bouton de retour touché par la mère après un vocal d'information. */
export type Retour = "compris" | "question" | "aide";

/** Relance par appel WhatsApp d'un vocal resté sans écoute. */
export type AppelRelance = "en_cours" | "decroche" | "sans_reponse" | "refuse" | "echec";

/** Question ou demande d'aide, à traiter par l'agent du centre de l'enfant. Jamais montrée au pilotage. */
export type Demande = {
  id: string;
  type: "question" | "aide";
  date: string; // ISO date-heure
  traitee?: boolean;
};

/** Alerte de la table alerts, déjà filtrée par rôle et par centre par la base (sql/17_alertes_risque.sql). */
export type AlerteBase = {
  id: string;
  type: string; // missed_7d, growth_orient, growth_surveiller, growth_stagnation, birth_cert_missing, reply_unavailable, referral...
  statut: "open" | "acknowledged";
  creeLe: string;
};

/** Résultat de la dernière mesure, calculé par la base (z-scores OMS, règle de Gerson). */
export type CroissanceBase = {
  statut: "normal" | "a_surveiller" | "a_orienter" | null;
  indicateur: "poids" | "taille" | "imc" | null;
  tendance: "ok" | "stagnation" | "chute" | null;
  date: string;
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
  demandes: Demande[];
  presences: string[]; // dates de présence à la garderie
  depistages: Record<string, "ok" | "a_surveiller" | "a_orienter">; // age clé -> résultat
  demo?: boolean; // enfant mis en avant pour le parcours de démonstration
  /** Alertes ouvertes de la base (agent : son centre ; éducatrice : celles qui lui sont destinées). */
  alertesBase?: AlerteBase[];
  /** Score de risque d'abandon (vue v_risque_enfants) ; null si le rôle n'y a pas accès. */
  risque?: number | null;
  croissanceBase?: CroissanceBase | null;
  /** Dépistage « à orienter » : date du passage chez le spécialiste (âge clé -> date ou null). */
  specialistes?: Record<string, string | null>;
  /** Identifiants des dossiers réunis dans celui-ci (anti-doublon) : leur carte QR mène ici. */
  anciensIds?: string[];
  /** Enfant d'un autre centre : carnet ouvert par le scan de sa carte jusqu'à cette date-heure (sql/31). */
  accesHorsCentre?: string;
};

export type MessageEnvoye = {
  id: string;
  messageId: string; // id du catalogue (index_messages.json)
  enfantId: string | null;
  date: string; // ISO date-heure
  statut: "envoye" | "ecoute" | "repondu";
  reponse?: "1" | "2";
  retour?: Retour;
  appel?: AppelRelance;
  cible?: string; // pour les annonces
  nbFamilles?: number;
  origine: "famille" | "systeme";
  /** Message préparé dans le navigateur (annonce) : rien n'est encore parti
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

export type Session = {
  role: Role;
  nom: string;
  fonction: string;
  lieu: string;
};
