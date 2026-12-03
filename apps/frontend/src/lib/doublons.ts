// Anti-doublon entre la garderie et le centre de santé (sql/18_doublons.sql, apps/backend/app/doublons.py).
// L'agent seul voit ces écrans : l'éducatrice ne tranche jamais un doute.

import { backend } from "./base";

/** Dossier déjà inscrit qui ressemble à l'enfant qu'on inscrit (le strict nécessaire pour trancher). */
export type Candidat = {
  id: string;
  prenom: string;
  naissance: string;
  sexe: "F" | "M" | null;
  lieu: string;
  telephone: string | null; // masqué : « •• •• •• 56 »
  certitude: "sur" | "doute";
  raison: "prenom_date" | "date_telephone" | "prenom_telephone";
};

export const RAISONS: Record<Candidat["raison"], string> = {
  prenom_date: "Même prénom et même date de naissance, autre numéro de téléphone",
  date_telephone: "Même date de naissance et même numéro, prénom écrit autrement",
  prenom_telephone: "Même prénom et même numéro, date de naissance proche",
};

export const chercherDoublons = (prenom: string, naissance: string, telephone: string) =>
  backend<Candidat[]>("app/enfants/doublons", "POST", { prenom, naissance, telephone });

export type FicheDoublon = { id: string; prenom: string; naissance: string; sexe: "F" | "M" | null; telephone: string | null; lieu: string; inscrit_le: string };
export type Doute = { id: string; raison: Candidat["raison"]; nouveau: FicheDoublon; existant: FicheDoublon };

export const listerDoutes = () => backend<Doute[]>("app/doublons");

export const trancherDoute = (id: string, decision: "meme" | "different") =>
  backend<{ ok: boolean; garde: string | null }>(`app/doublons/${id}`, "POST", { decision });
