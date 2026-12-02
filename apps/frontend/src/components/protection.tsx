"use client";

// Signalement confidentiel d'un enfant en danger (dossier, partie 2.10).
// Cas grave : il est transmis à l'UNICEF (espace de pilotage), avec le prénom de l'enfant et
// le numéro des parents. Ni la famille, ni l'auteur, ni les autres utilisateurs ne peuvent le
// relire (sql/12_garderie_protection.sql et 13_alertes_unicef.sql).

import { CheckCircle2, PhoneCall, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { useStore, type CategorieProtection } from "@/lib/store";
import type { Enfant } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Bouton, Fenetre } from "./ui";

/** Ligne nationale de protection de l'enfance (Allô 1011, 24 h sur 24). */
export const NUMERO_PROTECTION = "1011";

const CATEGORIES: Record<CategorieProtection, string> = {
  violence_physique: "Violence physique",
  negligence: "Négligence grave",
  violence_sexuelle: "Violence sexuelle",
  exploitation: "Exploitation (travail, mendicité)",
  autre: "Autre situation de danger",
};

const appel1011 = (
  <a
    href={`tel:${NUMERO_PROTECTION}`}
    className="inline-flex h-10 items-center gap-2 rounded-md bg-red-700 px-3.5 text-[0.92rem] font-semibold text-white hover:bg-red-800"
  >
    <PhoneCall size={17} /> Appeler Allô {NUMERO_PROTECTION}
  </a>
);

export function BoutonProtection({ enfant }: { enfant: Enfant }) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <Bouton variante="fantome" icone={ShieldAlert} onClick={() => setOuvert(true)}>
        Enfant en danger
      </Bouton>
      {ouvert && <FenetreProtection enfant={enfant} onFermer={() => setOuvert(false)} />}
    </>
  );
}

function FenetreProtection({ enfant, onFermer }: { enfant: Enfant; onFermer: () => void }) {
  const proteger = useStore((s) => s.proteger);
  const [categorie, setCategorie] = useState<CategorieProtection | null>(null);
  const [note, setNote] = useState("");
  const [appele, setAppele] = useState(false);
  const [etat, setEtat] = useState<"saisie" | "envoi" | "envoye" | "echec">("saisie");

  const envoyer = async () => {
    if (!categorie) return;
    setEtat("envoi");
    try {
      await proteger(enfant.id, { categorie, note: note.trim() || undefined, appel1011: appele });
      setEtat("envoye");
    } catch {
      setEtat("echec");
    }
  };

  return (
    <Fenetre titre={`${enfant.prenom} : enfant en danger`} onFermer={onFermer}>
      {etat === "envoye" ? (
        <div className="space-y-3 p-4">
          <p className="flex items-center gap-2 font-semibold text-ok">
            <CheckCircle2 size={20} /> Signalement enregistré
          </p>
          <p className="text-[0.92rem] text-fg-soft">
            Il est transmis de façon confidentielle à l&apos;UNICEF. Personne d&apos;autre ne peut le lire, ni dans la famille ni parmi les utilisateurs de
            l&apos;application, vous comprise.
          </p>
          <p className="text-[0.92rem] text-fg-soft">Si l&apos;enfant est en danger immédiat, appelez aussi Allô {NUMERO_PROTECTION}, 24 h sur 24.</p>
          <div className="flex flex-wrap justify-end gap-2">
            {appel1011}
            <Bouton variante="secondaire" onClick={onFermer}>
              Fermer
            </Bouton>
          </div>
        </div>
      ) : (
        <form
          className="space-y-4 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void envoyer();
          }}
        >
          <div className="space-y-2 rounded-md bg-card-muted px-3 py-2.5 text-[0.9rem]">
            <p>
              <strong>Signalement confidentiel, transmis à l&apos;UNICEF.</strong> Ni la famille ni les autres utilisateurs ne le verront.
            </p>
            <p className="text-fg-soft">Danger immédiat : appelez d&apos;abord Allô {NUMERO_PROTECTION}, 24 h sur 24.</p>
            {appel1011}
          </div>

          <fieldset>
            <legend className="mb-2 font-semibold">De quoi s&apos;agit-il ?</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(Object.keys(CATEGORIES) as CategorieProtection[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={categorie === c}
                  onClick={() => setCategorie(c)}
                  className={cn(
                    "rounded-md border px-3 py-2.5 text-left text-[0.9rem]",
                    categorie === c ? "border-primary-600 bg-brand-soft font-medium text-brand-fg ring-1 ring-primary-600" : "border-line-strong hover:bg-card-muted",
                  )}
                >
                  {CATEGORIES[c]}
                </button>
              ))}
            </div>
          </fieldset>

          <label className="block">
            <span className="mb-1 block text-[0.9rem] font-medium">Ce que vous avez vu ou entendu</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 1000))}
              rows={3}
              placeholder="Les faits, avec la date et l'heure. Pas de suppositions."
              className="input w-full px-3 py-2"
            />
          </label>

          <label className="flex items-center gap-2 text-[0.92rem]">
            <input type="checkbox" checked={appele} onChange={(e) => setAppele(e.target.checked)} className="size-4" />
            J&apos;ai aussi appelé Allô {NUMERO_PROTECTION}
          </label>

          {etat === "echec" && (
            <p className="rounded-md bg-danger-soft px-3 py-2 text-[0.9rem] text-danger">
              Le signalement n&apos;a pas pu être enregistré (réseau ?). Réessayez, et en cas de danger immédiat appelez Allô {NUMERO_PROTECTION}.
            </p>
          )}

          <div className="flex justify-end">
            <Bouton type="submit" variante="danger" disabled={!categorie} chargement={etat === "envoi"} className="w-full sm:w-auto">
              Envoyer le signalement confidentiel
            </Bouton>
          </div>
        </form>
      )}
    </Fenetre>
  );
}
