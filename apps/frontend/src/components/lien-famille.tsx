"use client";

import { Check, Copy, Link2, MessageCircle, X } from "lucide-react";
import { useState } from "react";
import { backend } from "@/lib/base";
import { dateCourte } from "@/lib/dates";
import { Bouton } from "./ui";

/** Réponse de POST /app/enfants/{id}/lien-famille (apps/backend/app/famille.py). */
type LienFamille = {
  url: string;
  expire_le: string;
  envoye: boolean;
  raison: "simulation" | "fenetre" | "non_autorise" | "erreur" | null;
  telephone: string;
  texte: string;
};

const RAISON: Record<NonNullable<LienFamille["raison"]>, string> = {
  simulation: "Mode simulation : rien ne part sur WhatsApp.",
  fenetre: "La mère n'a pas écrit au numéro du centre depuis 24 heures : WhatsApp refuse un message libre.",
  non_autorise: "Ce numéro n'est pas dans la liste des destinataires autorisés.",
  erreur: "WhatsApp a refusé l'envoi.",
};

/** Agent : envoie à la famille le lien de son espace (carnet, vaccins, courbes). */
export function BoutonLienFamille({ enfantId }: { enfantId: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [resultat, setResultat] = useState<LienFamille | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);

  const creer = async () => {
    setEnvoi(true);
    setErreur(null);
    try {
      setResultat(await backend<LienFamille>(`app/enfants/${enfantId}/lien-famille`, "POST"));
    } catch (e) {
      setErreur((e as Error).message.replace(/^Backend \(\d+\) : /, ""));
    } finally {
      setEnvoi(false);
    }
  };

  const fermer = () => {
    setOuvert(false);
    setResultat(null);
    setErreur(null);
    setCopie(false);
  };

  return (
    <span className="relative">
      <Bouton variante="secondaire" icone={Link2} onClick={() => setOuvert((o) => !o)}>
        Espace famille
      </Bouton>
      {ouvert && (
        <div className="absolute right-0 z-30 mt-2 w-80 rounded-lg border border-line bg-card p-4 text-[0.88rem] shadow-lg">
          <div className="mb-2 flex items-start justify-between gap-2">
            <p className="font-semibold">Lien de l&apos;espace famille</p>
            <button onClick={fermer} aria-label="Fermer" className="rounded p-0.5 text-muted hover:bg-card-muted">
              <X size={15} />
            </button>
          </div>
          {!resultat ? (
            <>
              <p className="text-fg-soft">
                La famille voit les vaccins et les courbes de son enfant, depuis son téléphone, pendant 30 jours. Un nouveau lien remplace l&apos;ancien.
              </p>
              {erreur && <p className="mt-2 text-danger">{erreur}</p>}
              <Bouton taille="sm" className="mt-3" disabled={envoi} onClick={() => void creer()}>
                {envoi ? "Création…" : "Créer et envoyer"}
              </Bouton>
            </>
          ) : resultat.envoye ? (
            <p className="flex items-start gap-2 text-ok">
              <Check size={16} className="mt-0.5 shrink-0" /> Envoyé sur WhatsApp. Valable jusqu&apos;au {dateCourte(resultat.expire_le.slice(0, 10))}.
            </p>
          ) : (
            <>
              <p className="text-fg-soft">{resultat.raison ? RAISON[resultat.raison] : null} Envoyez-le depuis votre téléphone :</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={`https://wa.me/${resultat.telephone}?text=${encodeURIComponent(resultat.texte)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary-600 px-3 text-[0.85rem] font-medium text-white hover:bg-primary-700"
                >
                  <MessageCircle size={15} /> Ouvrir WhatsApp
                </a>
                <Bouton
                  taille="sm"
                  variante="secondaire"
                  icone={copie ? Check : Copy}
                  onClick={() => navigator.clipboard?.writeText(resultat.url).then(() => setCopie(true), () => undefined)}
                >
                  {copie ? "Copié" : "Copier le lien"}
                </Bouton>
              </div>
              <p className="mt-2 text-[0.8rem] text-muted">La famille peut aussi écrire « carnet » au numéro WhatsApp du projet.</p>
            </>
          )}
        </div>
      )}
    </span>
  );
}
