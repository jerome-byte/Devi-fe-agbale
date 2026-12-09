import index from "@/data/index_messages.json";
import type { CentreId, Enfant, MessageEnvoye, Retour } from "./types";

export type AudioCatalogue = {
  prenom: string | null;
  centre: string | null;
  ogg: string;
  duree_s: number;
};

export type MessageCatalogue = {
  id: string;
  categorie: string;
  priorite: number;
  declencheur: string;
  destinataire: string;
  canal: string;
  texte_fr: string;
  modele_ewe: string;
  variables: string[];
  boutons: { bouton: string; libelle: string; message_suivant: string }[];
  audios: AudioCatalogue[];
};

export const CATALOGUE = index.messages as unknown as MessageCatalogue[];
export const PRENOMS_DISPONIBLES = index.prenoms_disponibles as Record<string, string>;
export const CENTRES = index.centres as Record<CentreId, string>;

/** Nom réel du centre de l'enfant (pas seulement les deux centres qui ont de l'audio). */
export function nomCentreEnfant(e: Pick<Enfant, "centre" | "centreNom">): string {
  return e.centreNom || (e.centre ? CENTRES[e.centre] : "");
}

const normaliserNom = (t: string) =>
  t.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * « Centre de santé d'Agoè » -> « agoe » : le centre qui a ses audios.
 * null pour un centre sans audio (créé par le pilotage) : on n'utilise jamais l'audio d'un autre centre.
 */
export function centreDepuisNom(nom: string | null | undefined): CentreId | null {
  if (!nom) return null;
  const n = normaliserNom(nom);
  return (Object.keys(CENTRES) as CentreId[]).find((c) => n.includes(normaliserNom(CENTRES[c]))) ?? null;
}

/** Les 10 prénoms qui ont leurs audios (clés canoniques). */
export const PRENOMS_VOIX = [...new Set(Object.values(PRENOMS_DISPONIBLES))];

export const SEXE_PRENOM: Record<string, "F" | "M"> = {
  Kosi: "M",
  Ama: "F",
  Yao: "M",
  Afi: "F",
  Kodzo: "M",
  Akosiwa: "F",
  Komi: "M",
  Sena: "F",
  Abla: "F",
  Mawuli: "M",
};

/** Annonce enregistrée au micro par le pilotage (sql/33_annonces_enregistrees.sql) : hors catalogue. */
const ANNONCE_ENREGISTREE: MessageCatalogue = {
  id: "annonce_vocale",
  categorie: "Annonce",
  priorite: 1,
  declencheur: "Annonce enregistrée et validée par le pilotage",
  destinataire: "Familles de la zone",
  canal: "WhatsApp vocal",
  texte_fr: "Annonce enregistrée par le pilotage",
  modele_ewe: "",
  variables: [],
  boutons: [],
  audios: [],
};

export function messageCatalogue(id: string): MessageCatalogue | undefined {
  return id === ANNONCE_ENREGISTREE.id ? ANNONCE_ENREGISTREE : CATALOGUE.find((m) => m.id === id);
}

export function prenomCanonique(prenom: string): string | null {
  const p = prenom.trim();
  const k = Object.keys(PRENOMS_DISPONIBLES).find((x) => x.toLowerCase() === p.toLowerCase());
  return k ? PRENOMS_DISPONIBLES[k] : null;
}

/** Retourne le chemin public de l'audio .ogg pour un message et un enfant donnés. */
export function audioPour(messageId: string, enfant?: Pick<Enfant, "prenom" | "centre" | "centreNom"> | null) {
  const m = messageCatalogue(messageId);
  if (!m) return null;
  let a: AudioCatalogue | undefined;
  if (!m.variables.length) a = m.audios[0];
  else {
    const p = enfant ? prenomCanonique(enfant.prenom) : null;
    if (!p) return null;
    a = m.audios.find((x) => x.prenom === p && (!m.variables.includes("centre") || x.centre === enfant?.centre));
  }
  if (!a) return null;
  return { src: "/" + a.ogg, duree: a.duree_s };
}

export function texteMessage(messageId: string, enfant?: Pick<Enfant, "prenom" | "centre" | "centreNom"> | null) {
  const m = messageCatalogue(messageId);
  if (!m) return { fr: "", ewe: "" };
  const remplir = (t: string) =>
    t
      .replaceAll("{prenom}", enfant?.prenom ?? "votre enfant")
      .replaceAll("{centre}", enfant ? nomCentreEnfant(enfant) : "votre quartier");
  return { fr: remplir(m.texte_fr), ewe: remplir(m.modele_ewe) };
}

/** Boutons de retour envoyés après chaque vocal d'information (apps/backend/app/catalogue.py). */
export const RETOURS: { id: Retour; libelle: string }[] = [
  { id: "compris", libelle: "J'ai compris" },
  { id: "question", libelle: "J'ai une question" },
  { id: "aide", libelle: "J'ai besoin d'aide" },
];

// Vocaux qui reçoivent les boutons de retour : même liste que AVEC_RETOUR dans
// apps/backend/app/catalogue.py (le détail des messages sans boutons y est expliqué).
// Pas de boutons après la bienvenue (premier message, avec la carte de suivi), les réponses,
// les annonces de masse (« 0 » pour se désabonner) ni les messages de l'appel vocal.
const AVEC_RETOUR = new Set([
  "rappel_j2", "rappel_veille", "rappel_jour_j",
  "acte_naissance", "pesee", "croissance",
  "depistage", "orientation",
  "rappel_vitamine_a", "rappel_deparasitage",
  "nutrition_0_5", "nutrition_6_8", "nutrition_9_11", "nutrition_12_23", "nutrition_24_59", "nutrition_1",
]);

/** Boutons de retour (« J'ai compris »...) : seulement les vocaux de AVEC_RETOUR, adressés à une famille. */
export function aDesRetours(m: MessageCatalogue) {
  return !m.boutons.length && AVEC_RETOUR.has(m.id) && m.destinataire === "Famille";
}

type CleReponse = NonNullable<MessageEnvoye["reponse"]> | Retour;

/** Réponse de la famille à un message (boutons 1 / 2 ou bouton de retour), pour les listes et notifications. */
export const REPONSE_FAMILLE: Record<CleReponse, { marque: string; texte: string; ton: "ok" | "warn" | "danger" }> = {
  "1": { marque: "1", texte: "Viendra au centre", ton: "ok" },
  "2": { marque: "2", texte: "A un empêchement", ton: "danger" },
  compris: { marque: "✓", texte: "A compris le message", ton: "ok" },
  question: { marque: "?", texte: "A une question", ton: "warn" },
  aide: { marque: "!", texte: "Demande de l'aide", ton: "danger" },
};

export function reponseFamille(m: MessageEnvoye) {
  const cle = m.reponse ?? m.retour;
  return cle ? REPONSE_FAMILLE[cle] : null;
}

export const CATEGORIE_COULEUR: Record<string, string> = {
  Inscription: "bg-forest-100 text-forest-800",
  Vaccination: "bg-sky-100 text-sky-800",
  Protection: "bg-clay-100 text-clay-800",
  Croissance: "bg-sun-100 text-sun-900",
  Nutrition: "bg-leaf-100 text-leaf-800",
  Dépistage: "bg-violet-100 text-violet-800",
  Annonce: "bg-ink-100 text-ink-800",
};
