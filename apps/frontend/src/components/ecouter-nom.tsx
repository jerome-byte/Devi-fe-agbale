"use client";

// Bouton « Écouter » : fait dire un prénom (inscription) ou un nom de centre (pilotage) tel
// que la voix éwé le lira dans les messages. Si ça sonne faux, on écrit le nom comme il se dit.

import { Loader2, Volume2 } from "lucide-react";
import { useRef, useState } from "react";
import { ecouterNom } from "@/lib/voix-dynamique";
import { cn } from "@/lib/utils";

export function EcouterNom({
  type,
  nom,
  prononciation,
  onPrononciation,
  className,
}: {
  type: "prenom" | "centre";
  nom: string;
  prononciation: string;
  onPrononciation: (v: string) => void;
  className?: string;
}) {
  const [charge, setCharge] = useState(false);
  const [lu, setLu] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const lecteur = useRef<HTMLAudioElement | null>(null);
  const quoi = type === "prenom" ? "le prénom" : "le nom";

  const ecouter = async () => {
    if (!nom.trim()) return;
    setCharge(true);
    setErreur(null);
    try {
      const r = await ecouterNom(type, nom, prononciation);
      setLu(r.lu);
      lecteur.current?.pause();
      lecteur.current = new Audio(r.src);
      await lecteur.current.play();
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setCharge(false);
    }
  };

  return (
    <div className={cn("rounded-xl bg-card-muted p-3 ring-1 ring-line", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={ecouter}
          disabled={!nom.trim() || charge}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary-600 px-3 text-sm font-medium text-white disabled:opacity-50"
        >
          {charge ? <Loader2 size={15} className="animate-spin" /> : <Volume2 size={15} />}
          Écouter {quoi}
        </button>
        {lu && !erreur && (
          <span className="text-[0.82rem] text-muted">
            La voix lit : <span className="font-medium text-fg">{lu}</span>
          </span>
        )}
      </div>
      <label className="mt-2 block">
        <span className="text-[0.82rem] text-muted">
          Si ça sonne faux, écrivez {quoi} comme il se dit{type === "prenom" ? " (ex. « Kristel » pour Christelle)" : ""} :
        </span>
        <input
          className="input mt-1"
          value={prononciation}
          onChange={(e) => onPrononciation(e.target.value)}
          maxLength={type === "prenom" ? 60 : 80}
          placeholder="Facultatif"
        />
      </label>
      {erreur && <p className="mt-1.5 text-[0.82rem] text-danger">{erreur}</p>}
    </div>
  );
}
