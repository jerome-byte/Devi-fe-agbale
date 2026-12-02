"use client";

// Audio d'un message pour un enfant : l'audio déjà généré s'il existe (10 prénoms et centres
// de la démo), sinon l'audio fabriqué par le service de voix avec son vrai prénom et son centre.

import { Loader2, Play } from "lucide-react";
import { useState } from "react";
import { LecteurAudio } from "@/components/lecteur-audio";
import type { Enfant } from "@/lib/types";
import { cn } from "@/lib/utils";
import { audioPour } from "@/lib/voix";
import { audioMessage } from "@/lib/voix-dynamique";

const dureeDe = (src: string) =>
  new Promise<number>((ok) => {
    const a = new Audio();
    a.preload = "metadata";
    a.onloadedmetadata = () => ok(Number.isFinite(a.duration) ? a.duration : 0);
    a.onerror = () => ok(0);
    a.src = src;
  });

export function AudioMessage({
  messageId,
  enfant,
  variante,
  compact,
  nbBarres,
  onLecture,
  sinon,
}: {
  messageId: string;
  enfant: Enfant;
  variante?: React.ComponentProps<typeof LecteurAudio>["variante"];
  compact?: boolean;
  nbBarres?: number;
  onLecture?: () => void;
  /** Affiché si aucun audio ne peut être obtenu. */
  sinon: React.ReactNode;
}) {
  const statique = audioPour(messageId, enfant);
  const [fabrique, setFabrique] = useState<{ src: string; duree: number } | null>(null);
  const [etat, setEtat] = useState<"attente" | "charge" | "erreur">("attente");

  if (statique)
    return <LecteurAudio src={statique.src} duree={statique.duree} variante={variante} compact={compact} nbBarres={nbBarres} onLecture={onLecture} />;
  if (fabrique)
    return <LecteurAudio src={fabrique.src} duree={fabrique.duree} variante={variante} compact={compact} nbBarres={nbBarres} onLecture={onLecture} />;
  if (etat === "erreur") return <>{sinon}</>;

  const charger = async () => {
    setEtat("charge");
    try {
      const src = await audioMessage(enfant.id, messageId);
      setFabrique({ src, duree: await dureeDe(src) });
    } catch {
      setEtat("erreur");
    }
  };

  return (
    <button
      type="button"
      onClick={charger}
      disabled={etat === "charge"}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.8rem] font-medium",
        variante === "whatsapp" ? "bg-[#128c7e] text-white" : "bg-primary-600 text-white",
      )}
    >
      {etat === "charge" ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
      {etat === "charge" ? "La voix prépare le message…" : "Écouter le message"}
    </button>
  );
}
