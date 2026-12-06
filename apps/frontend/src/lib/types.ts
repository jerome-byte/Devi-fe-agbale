export type Role = "agent" | "educatrice" | "pilotage";

export type CentreId = "be_kpota" | "sylvanus_olympio";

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

export type Enfant = {
  id: string; // identifiant porté par le QR, sans donnée personnelle
  prenom: string;
  nom: string;
  sexe: Sexe;
  naissance: string;
  mere: { nom: string; telephone: string };
  langue: Langue;
  centre: CentreId;
  quartier: string;
  garderie: string | null;
  acteNaissance: boolean;
  inscritLe: string;
  vaccins: Record<string, string>; // doseId -> date d'administration
  pesees: Pesee[];
  reponses: Reponse[];
  demandes: Demande[];
  presences: string[]; // dates de présence à la garderie
  depistages: Record<string, "ok" | "a_orienter">; // age clé -> résultat
  demo?: boolean; // enfant mis en avant pour le parcours de démonstration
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
};

export type Session = {
  role: Role;
  nom: string;
  fonction: string;
  lieu: string;
};
