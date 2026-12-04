"use client";

import { Ban, CheckCircle2, History, Info, Megaphone, Save, Send, ShieldCheck, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { LecteurAudio } from "@/components/lecteur-audio";
import { Bouton, Carte, CarteEntete, Champ, EntetePage, Pagination, Pastille, Selecteur, Tableau, Vide, usePagination } from "@/components/ui";
import { annulerAnnonce, cibleAnnonce, enregistrerAnnonce, journalAnnonces, validerAnnonce, type Cible, type LigneAnnonce } from "@/lib/annonces";
import { dateCourte, heure } from "@/lib/dates";
import { chargerVuesPilotage } from "@/lib/pilotage";
import { cn } from "@/lib/utils";
import { CATALOGUE, audioPour } from "@/lib/voix";

// Seulement les annonces sans prénom ni centre : aucune donnée d'enfant dans un message de masse
// (le backend le revérifie).
const ANNONCES = CATALOGUE.filter((m) => m.categorie === "Annonce" && !m.variables.length);
const STATUTS: Record<LigneAnnonce["statut"], { l: string; t: "ok" | "warn" | "neutre" }> = {
  brouillon: { l: "À valider", t: "warn" },
  envoyee: { l: "Envoyée", t: "ok" },
  annulee: { l: "Annulée", t: "neutre" },
};

export default function Annonces() {
  const [choix, setChoix] = useState(ANNONCES[0]?.id ?? "");
  const [zoneId, setZoneId] = useState<number | null>(null);
  const [zones, setZones] = useState<{ id: number; nom: string }[]>([]);
  const [cible, setCible] = useState<Cible | null>(null);
  const [journal, setJournal] = useState<LigneAnnonce[]>([]);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const [enCours, setEnCours] = useState(false);

  // Le pilotage ne lit pas les dossiers des enfants : seulement la liste des zones (vue agrégée).
  useEffect(() => {
    let actif = true;
    chargerVuesPilotage()
      .then((v) => actif && setZones(v.zones.map((z) => ({ id: Number(z.zone_id), nom: z.zone })).sort((a, b) => a.nom.localeCompare(b.nom))))
      .catch(() => undefined);
    return () => {
      actif = false;
    };
  }, []);

  // Familles ciblées : toujours calculées par le serveur (une par numéro, sans les désabonnés).
  useEffect(() => {
    let actif = true;
    cibleAnnonce(zoneId)
      .then((c) => actif && setCible(c))
      .catch((e: Error) => actif && setMessage({ ok: false, texte: e.message }));
    return () => {
      actif = false;
    };
  }, [zoneId]);

  const chargerJournal = useCallback(async () => {
    try {
      setJournal(await journalAnnonces());
    } catch (e) {
      setMessage({ ok: false, texte: (e as Error).message });
    }
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => void chargerJournal(), 0);
    return () => window.clearTimeout(t);
  }, [chargerJournal]);

  const agir = async (action: () => Promise<string>) => {
    setEnCours(true);
    setMessage(null);
    try {
      setMessage({ ok: true, texte: await action() });
      await chargerJournal();
      setCible(await cibleAnnonce(zoneId));
    } catch (e) {
      setMessage({ ok: false, texte: (e as Error).message.replace(/^Backend \(\d+\) : /, "") });
    } finally {
      setEnCours(false);
    }
  };

  const titre = (modele: string) => ANNONCES.find((x) => x.id === modele)?.texte_fr ?? modele;
  const aValider = journal.filter((a) => a.statut === "brouillon");
  const pag = usePagination(journal, 10);
  const limiteAtteinte = !!cible && cible.envoyees_7j >= cible.par_semaine;

  return (
    <>
      <EntetePage
        titre="Annonces vocales"
        description="Un message validé, une zone : chaque famille l'entend en éwé sur WhatsApp. Une personne enregistre l'annonce, une autre la valide."
        ariane={[{ libelle: "Familles" }, { libelle: "Annonces vocales" }]}
      />

      {message && (
        <p className={cn("mb-4 flex items-start gap-2 rounded-md px-3 py-2 text-[0.9rem]", message.ok ? "bg-ok-soft text-ok" : "bg-danger-soft text-danger")}>
          {message.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <Info size={16} className="mt-0.5 shrink-0" />} {message.texte}
        </p>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <Carte className="xl:col-span-2">
          <CarteEntete titre="1. Choisir le message" description="Messages validés par le référent médical, sans prénom ni centre" icone={Megaphone} />
          <ul className="divide-y divide-line">
            {ANNONCES.map((a) => {
              const au = audioPour(a.id);
              const actif = choix === a.id;
              return (
                <li key={a.id}>
                  <div onClick={() => setChoix(a.id)} className={cn("flex cursor-pointer gap-3 px-4 py-3 transition-colors", actif ? "bg-brand-soft" : "hover:bg-card-muted")}>
                    <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border-2", actif ? "border-primary-600" : "border-line-strong")}>
                      {actif && <span className="size-1.5 rounded-full bg-primary-600" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{a.texte_fr}</p>
                      <p className="mt-0.5 text-[0.85rem] italic text-muted">{a.modele_ewe}</p>
                      {au && (
                        <div onClick={(e) => e.stopPropagation()} className="mt-2 max-w-xs">
                          <LecteurAudio src={au.src} duree={au.duree} compact nbBarres={26} />
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Carte>

        <Carte className="self-start">
          <CarteEntete titre="2. Choisir la zone" icone={Users} />
          <div className="space-y-4 p-4">
            <Champ label="Zone">
              <Selecteur
                value={zoneId ?? ""}
                onChange={(e) => {
                  setCible(null);
                  setZoneId(e.target.value ? Number(e.target.value) : null);
                }}
              >
                <option value="">Tout le district</option>
                <optgroup label="Zones">
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.nom}
                    </option>
                  ))}
                </optgroup>
              </Selecteur>
            </Champ>
            <div className="rounded-md bg-card-muted px-3 py-2.5">
              <p className="tnum text-[1.65rem] font-semibold leading-none">{cible ? cible.familles : "…"}</p>
              <p className="mt-1 text-[0.85rem] text-muted">familles recevront le vocal (calcul du serveur, une par numéro, sans les familles désabonnées)</p>
            </div>
            {cible && !cible.assez_de_familles && (
              <p className="text-[0.85rem] text-danger">Moins de {cible.familles_min} familles : choisissez une zone plus large, pour qu&apos;on ne puisse reconnaître personne.</p>
            )}
            {limiteAtteinte && (
              <p className="text-[0.85rem] text-warn">
                Déjà {cible!.envoyees_7j} annonces envoyées ces 7 derniers jours (au plus {cible!.par_semaine} par semaine).
              </p>
            )}
            <Bouton
              className="w-full"
              icone={Save}
              disabled={!cible?.assez_de_familles || !choix || enCours}
              onClick={() =>
                void agir(async () => {
                  const r = await enregistrerAnnonce(choix, zoneId);
                  return `Annonce enregistrée pour ${r.familles} familles. Une autre personne du pilotage doit la valider pour l'envoyer.`;
                })
              }
            >
              Enregistrer l&apos;annonce
            </Bouton>
            <ul className="space-y-1 text-[0.8rem] text-muted">
              <li className="flex gap-1.5">
                <ShieldCheck size={14} className="mt-0.5 shrink-0" /> Au moins {cible?.familles_min ?? 20} familles par envoi, {cible?.par_semaine ?? 2} annonces par semaine au plus.
              </li>
              <li className="flex gap-1.5">
                <ShieldCheck size={14} className="mt-0.5 shrink-0" /> Une famille qui répond « 0 » ne reçoit plus d&apos;annonces.
              </li>
            </ul>
          </div>
        </Carte>
      </div>

      <Carte className="mt-4">
        <CarteEntete titre="3. Annonces à valider" description="Validées par une autre personne que celle qui les a enregistrées" icone={Send} />
        {aValider.length ? (
          <ul className="divide-y divide-line">
            {aValider.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{titre(a.modele)}</p>
                  <p className="text-[0.85rem] text-muted">
                    {a.zone ?? "Tout le district"} · {a.familles_prevues} familles · enregistrée par {a.cree_par_nom} le {dateCourte(a.cree_le.slice(0, 10))} à {heure(a.cree_le)}
                  </p>
                </div>
                <Bouton
                  taille="sm"
                  icone={Send}
                  disabled={enCours || limiteAtteinte || (a.cree_par_moi && !!cible?.validation_par_un_autre)}
                  title={a.cree_par_moi && cible?.validation_par_un_autre ? "Une autre personne du pilotage doit valider" : undefined}
                  onClick={() => void agir(async () => `Annonce envoyée à ${(await validerAnnonce(a.id)).familles} familles.`)}
                >
                  Valider et envoyer
                </Bouton>
                <Bouton taille="sm" variante="secondaire" icone={Ban} disabled={enCours} onClick={() => void agir(async () => (await annulerAnnonce(a.id), "Annonce annulée."))}>
                  Annuler
                </Bouton>
              </li>
            ))}
          </ul>
        ) : (
          <Vide icone={Send} titre="Aucune annonce à valider" className="py-8" />
        )}
      </Carte>

      <Carte className="mt-4">
        <CarteEntete titre="Journal des annonces" description="Qui a enregistré, qui a validé, quand, combien de familles" icone={History} />
        {journal.length ? (
          <Tableau>
            <thead>
              <tr>
                <th>Enregistrée</th>
                <th>Message</th>
                <th>Zone</th>
                <th>Validée</th>
                <th className="text-right">Familles</th>
                <th className="text-right">Écoutes</th>
                <th>État</th>
              </tr>
            </thead>
            <tbody>
              {pag.elements.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap">
                    <span className="tnum block">{dateCourte(a.cree_le.slice(0, 10))}</span>
                    <span className="block text-[0.82rem] text-muted">{a.cree_par_nom}</span>
                  </td>
                  <td className="min-w-56">{titre(a.modele)}</td>
                  <td className="whitespace-nowrap text-fg-soft">{a.zone ?? "Tout le district"}</td>
                  <td className="whitespace-nowrap">
                    {a.valide_le ? (
                      <>
                        <span className="tnum block">
                          {dateCourte(a.valide_le.slice(0, 10))}, {heure(a.valide_le)}
                        </span>
                        <span className="block text-[0.82rem] text-muted">{a.valide_par_nom}</span>
                      </>
                    ) : a.annule_le ? (
                      <span className="text-[0.85rem] text-muted">Annulée par {a.annule_par_nom}</span>
                    ) : (
                      <span className="text-muted">-</span>
                    )}
                  </td>
                  <td className="tnum text-right">{a.familles ?? a.familles_prevues}</td>
                  <td className="tnum text-right">{a.statut === "envoyee" ? a.ecoutes : "-"}</td>
                  <td>
                    <Pastille ton={STATUTS[a.statut].t} taille="sm" point>
                      {STATUTS[a.statut].l}
                    </Pastille>
                  </td>
                </tr>
              ))}
            </tbody>
          </Tableau>
        ) : (
          <Vide icone={Megaphone} titre="Aucune annonce" />
        )}
        {journal.length > 0 && <Pagination page={pag.page} pages={pag.pages} onChange={pag.setPage} total={journal.length} parPage={10} libelle="annonces" />}
      </Carte>
    </>
  );
}
