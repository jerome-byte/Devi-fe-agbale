/**
 * Quartiers proposés à l'inscription, par aire de santé.
 * (Les enfants viennent tous de Supabase : l'application ne génère plus de données fictives.)
 */
import type { CentreId } from "./types";

export const QUARTIERS: Record<CentreId, string[]> = {
  be_kpota: ["Bè-Kpota", "Bè", "Akodessewa", "Hédzranawoé", "Ablogamé", "Kpota"],
  sylvanus_olympio: ["Tokoin", "Nyékonakpoè", "Kodjoviakopé", "Amoutivé", "Adakpamé", "Hanoukopé"],
};
