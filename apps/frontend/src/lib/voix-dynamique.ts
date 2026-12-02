// Voix fabriquée avec le vrai prénom et le vrai centre (service de voix, apps/voix).
//
// Les 10 prénoms et les centres de la démo ont des audios déjà générés (lib/voix.ts).
// Pour tout autre prénom ou centre, le backend fait fabriquer l'audio par le service de voix :
// les lettres que la voix ne lit pas sont converties (j -> dz, q -> k, c -> k ou s), et la
// prononciation saisie à l'inscription (ou par le pilotage, pour un centre) passe avant.

import { backend } from "./base";

type ReponseAudio = { lu: string; audio: string; format: string };

const enDataUrl = (r: ReponseAudio) => `data:${r.format};base64,${r.audio}`;

/** Fait dire un prénom ou un nom de centre tel que la voix le lira. */
export async function ecouterNom(type: "prenom" | "centre", texte: string, prononciation?: string) {
  const r = await backend<ReponseAudio>("app/voix/ecouter", "POST", {
    type,
    texte: texte.trim(),
    prononciation: prononciation?.trim() || null,
  });
  return { lu: r.lu, src: enDataUrl(r) };
}

const memoire = new Map<string, string>();

/** Audio d'un message pour cet enfant, fabriqué à la demande (gardé pendant la session). */
export async function audioMessage(enfantId: string, messageId: string): Promise<string> {
  const cle = `${enfantId}|${messageId}`;
  const deja = memoire.get(cle);
  if (deja) return deja;
  const r = await backend<ReponseAudio>(`app/enfants/${enfantId}/voix/${encodeURIComponent(messageId)}`);
  const src = enDataUrl(r);
  memoire.set(cle, src);
  return src;
}
