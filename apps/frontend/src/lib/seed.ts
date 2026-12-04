/**
 * Quartiers proposés à l'inscription, par aire de santé.
 * (Les enfants viennent tous de Supabase : l'application ne génère plus de données fictives.)
 */
import type { CentreId } from "./types";

export const QUARTIERS: Record<CentreId, string[]> = {
  sylvanus_olympio: ["Tokoin", "Nyékonakpoè", "Kodjoviakopé", "Amoutivé", "Adakpamé", "Hanoukopé"],
  be_kpota: ["Bè-Kpota", "Bè", "Akodessewa", "Hédzranawoé", "Ablogamé", "Kpota"],
  hanoukope: ["Hanoukopé", "Nyékonakpoè", "Kodjoviakopé", "Abobokomé", "Octaviano Nétimé", "Fréau Jardin"],
  adidogome: ["Adidogomé", "Sagbado", "Avédji", "Apédokoè", "Ségbé", "Amadahomé"],
  agoe: ["Agoè-Nyivé", "Agoè Zongo", "Cacavéli", "Togblékopé", "Légbassito", "Zanguéra"],
  djidjole: ["Djidjolé", "Totsi", "Agbalépédo", "Bè-Klikamé", "Doumassessé"],
  baguida: ["Baguida", "Avépozo", "Adamavo", "Kpogan", "Agbavi"],
};

/** Ligne affichée sous le nom du centre, à l'inscription. */
export const TYPE_CENTRE: Record<CentreId, string> = {
  sylvanus_olympio: "Centre hospitalier, Tokoin",
  be_kpota: "Unité de soins périphérique",
  hanoukope: "Centre de santé",
  adidogome: "Centre de santé",
  agoe: "Centre de santé",
  djidjole: "Centre de santé",
  baguida: "Centre de santé",
};
