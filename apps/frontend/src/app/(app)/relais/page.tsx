"use client";

// Mère relais (sql/24_mere_relais.sql) : les familles de son quartier à visiter, parce qu'un
// vaccin de l'enfant est manqué depuis 7 jours. Elle ne voit que ce qu'il faut pour la visite :
// ni le dossier de l'enfant, ni ses mesures, ni l'acte de naissance. Écran à affiner avec Blaise.

import { Check, DoorOpen, Phone, PhoneOff, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Bouton, Carte, CarteEntete, EntetePage, Pastille, Vide } from "@/components/ui";
import { backend, clientSupabase, estErreurReseau } from "@/lib/base";
import { dateCourte, libelleAge } from "@/lib/dates";
import { useAuJour, useStore } from "@/lib/store";

type Visite = {
  alerte_id: string;
  statut: "open" | "acknowledged";
  cree_le: string;
  prenom: string;
  naissance: string;
  quartier: string;
  mere: string | null;
  telephone: string | null;
  contact: string | null;
  date_prevue: string | null;
  jours_retard: number | null;
};

export default function MesVisites() {
  const session = useStore((s) => s.session)!;
  const auJour = useAuJour();
  const [visites, setVisites] = useState<Visite[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const charger = useCallback(async () => {
    const { data, error } = await clientSupabase().from("v_relais_visites").select("*").order("jours_retard", { ascending: false });
    if (error) setErreur(`Lecture des visites : ${error.message}`);
    else {
      setErreur(null);
      setVisites((data ?? []) as Visite[]);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void charger(), 0);
    return () => window.clearTimeout(t);
  }, [charger]);

  const noter = async (v: Visite, action: "visite_faite" | "injoignable") => {
    setEnCours(v.alerte_id);
    try {
      await backend(`app/relais/${v.alerte_id}`, "POST", { action, note: notes[v.alerte_id] || null });
      await charger();
    } catch (e) {
      setErreur(estErreurReseau(e) ? "Pas de réseau : réessayez plus tard." : (e as Error).message);
    } finally {
      setEnCours(null);
    }
  };

  return (
    <>
      <EntetePage
        titre="Mes visites"
        description={`${session.lieu} · familles dont l'enfant a manqué un vaccin depuis plus de 7 jours. Passez les voir et encouragez-les à aller au centre de santé.`}
        ariane={[{ libelle: "Mère relais" }, { libelle: "Mes visites" }]}
        actions={
          <Bouton variante="secondaire" icone={RefreshCw} onClick={() => void charger()}>
            Actualiser
          </Bouton>
        }
      />
      {erreur && <p className="mb-4 rounded-md bg-danger-soft px-3 py-2 text-[0.9rem] text-danger">{erreur}</p>}
      <Carte>
        <CarteEntete titre="Familles à visiter" description="Le centre de santé est prévenu en même temps que vous." icone={DoorOpen} />
        {visites === null ? (
          <p className="px-4 py-8 text-center text-muted">Chargement…</p>
        ) : visites.length ? (
          <ul className="divide-y divide-line">
            {visites.map((v) => (
              <li key={v.alerte_id} className="space-y-2 px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {v.prenom}, {libelleAge(v.naissance, auJour)}
                    </p>
                    <p className="text-[0.88rem] text-fg-soft">
                      Mère : {v.mere || "nom inconnu"} · {v.quartier}
                    </p>
                    <p className="text-[0.85rem] text-muted">
                      Vaccin {v.contact ? `des ${v.contact}` : ""} prévu le {v.date_prevue ? dateCourte(v.date_prevue) : "?"}
                      {v.jours_retard !== null ? `, en retard de ${v.jours_retard} jours` : ""}
                    </p>
                  </div>
                  {v.statut === "acknowledged" && (
                    <Pastille ton="warn" taille="sm" point>
                      Famille pas trouvée
                    </Pastille>
                  )}
                </div>
                <input
                  className="input"
                  placeholder="Note pour le centre (facultatif) : ex. viendra lundi"
                  maxLength={300}
                  value={notes[v.alerte_id] ?? ""}
                  onChange={(e) => setNotes((n) => ({ ...n, [v.alerte_id]: e.target.value }))}
                />
                <div className="flex flex-wrap gap-2">
                  {v.telephone && (
                    <a href={`tel:${v.telephone.replaceAll(" ", "")}`} className="inline-flex h-9 items-center gap-2 rounded-md border border-line-strong px-3 text-[0.9rem] font-medium hover:bg-card-muted">
                      <Phone size={16} /> Appeler
                    </a>
                  )}
                  <Bouton taille="sm" icone={Check} disabled={enCours === v.alerte_id} onClick={() => void noter(v, "visite_faite")}>
                    Visite faite
                  </Bouton>
                  {v.statut === "open" && (
                    <Bouton taille="sm" variante="secondaire" icone={PhoneOff} disabled={enCours === v.alerte_id} onClick={() => void noter(v, "injoignable")}>
                      Famille pas trouvée
                    </Bouton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Vide icone={DoorOpen} titre="Aucune visite à faire" description="Les familles du quartier sont à jour." />
        )}
      </Carte>
    </>
  );
}
