"use client";

import { AlertTriangle, BarChart3, Baby, ChevronRight, Download, FileX2, Headphones, Info, LineChart as IconeCourbe, Map as IconeCarte, MapPin, Megaphone, RefreshCw, Ruler, ShieldAlert, Sparkles, Syringe, TableProperties } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertesGraves } from "@/components/alertes-graves";
import { CarteZones } from "@/components/carte-zones";
import { Aide, Barre, Bouton, Carte, CarteEntete, EntetePage, Indicateur, Onglets, Pastille, Selecteur, Tableau } from "@/components/ui";
import { dateLongue } from "@/lib/dates";
import { chargerVuesPilotage, pilotageBase, zonesBase, type DonneesPilotage, type VuesPilotage } from "@/lib/pilotage";
import { couleursGraphe, useSombre } from "@/lib/prefs";
import { useAuJour, useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const CIBLE = 90;
const AIDE_RISQUE = (
  <>
    <span className="block font-semibold">Score de risque d&apos;abandon de chaque enfant</span>
    <span className="mt-1.5 block">3 points par rendez-vous de vaccin manqué</span>
    <span className="block">2 points sans acte de naissance</span>
    <span className="block">2 points si la courbe de poids stagne ou chute</span>
    <span className="block">1 point par message vocal non écouté (3 au plus)</span>
    <span className="block">1 point si la famille habite à plus de 4 km du centre</span>
    <span className="mt-1.5 block text-muted">Risque élevé : 10 points ou plus. Seuls les totaux par zone sont affichés, jamais les noms.</span>
  </>
);
const RAFRAICHIR_MS = 30_000;

/** Types de messages lisibles (codes de la base et du catalogue). */
const TYPES_MESSAGE: Record<string, string> = {
  WELCOME: "Bienvenue",
  "J-2": "Rappel J-2",
  "J-1": "Rappel de la veille",
  J0: "Rappel du jour J",
  MISSED_3: "Relance vaccin manqué",
  BIRTH_CERT: "Acte de naissance",
  PESEE: "Pesée due",
  CROISSANCE: "Croissance",
  VITAMINE_A: "Vitamine A",
  DEPARASITAGE: "Déparasitage",
  NUTRITION_0_5: "Conseil nutrition 0-5 mois",
  NUTRITION_6_8: "Conseil nutrition 6-8 mois",
  NUTRITION_9_11: "Conseil nutrition 9-11 mois",
  NUTRITION_12_23: "Conseil nutrition 12-23 mois",
  NUTRITION_24_59: "Conseil nutrition 24-59 mois",
  NUTRITION_SUIVI: "Suivi nutrition (a-t-il pu le faire ?)",
  orientation: "Orientation (dépistage)",
  reponse_vient: "Réponse : viendra",
  reponse_empechement: "Réponse : empêchement",
  annonce_vaccination: "Annonce : vaccination",
  annonce_vitamine_a: "Annonce : vitamine A",
  annonce_journee_sante: "Annonce : journée de santé",
};
const typeMessage = (code: string) => TYPES_MESSAGE[code] ?? code;

/** Export des chiffres affichés (agrégés, sans aucun nom) au format CSV, lisible dans Excel. */
function exporterCsv(d: DonneesPilotage, zone: string, auJour: string, district: string) {
  const l: (string | number)[][] = [
    ["Tableau de bord", district, zone, auJour],
    [],
    ["Indicateur", "Valeur", "Détail"],
    ["Enfants suivis", d.total, ""],
    ["Penta 3 à jour (%)", Math.round(d.penta3.taux), `${d.penta3.faits} sur ${d.penta3.eligibles}`],
    ["Abandon Penta 1 à 3 (%)", Math.round(d.abandon.taux), `${d.abandon.perdus} enfants`],
    ["Sans acte de naissance (%)", Math.round(d.sansActe.taux), `${d.sansActe.n} enfants`],
    ["Enfants à risque élevé", d.risque.n, `${Math.round(d.risque.taux)} %`],
    ["Vocaux écoutés (%)", Math.round(d.ecoute.taux), d.ecoute.detail],
    ["Dépistages : enfants dépistés", d.depistages.depistes, `sur ${d.depistages.eligibles} en âge`],
    ["Dépistages : à orienter", d.depistages.aOrienter, `${d.depistages.specialisteVu} vus par le spécialiste`],
    ["Alertes ouvertes", d.alertes, ""],
    [],
    ["Zone", "Enfants", "Penta 3 (%)", "Abandon (%)", "Sans acte (%)", "Risque élevé", "Rendez-vous manqués"],
    ...d.zones.map((z) => [z.q, z.n, z.penta3, z.abandon, z.sansActe, z.risque, z.retards]),
    [],
    ["Type de message", "Envoyés", "Écoutés", "Taux d'écoute (%)"],
    ...d.ecouteParType.map((e) => [typeMessage(e.code), e.envoyes, e.ecoutes, Math.round(e.taux)]),
  ];
  const csv = "\uFEFF" + l.map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(";")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `tableau_de_bord_${auJour}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Les vues agrégées de Cherif, relues toutes les 30 secondes. */
function useDonneesPilotage(zone: string) {
  const auJour = useAuJour();
  const [vues, setVues] = useState<VuesPilotage | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);

  // Lecture des vues : l'état n'est modifié qu'après la réponse de la base.
  const lireVues = useCallback(async () => {
    try {
      const v = await chargerVuesPilotage();
      setVues(v);
      setErreur(null);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    const premier = window.setTimeout(() => void lireVues(), 0);
    const t = window.setInterval(() => void lireVues(), RAFRAICHIR_MS);
    return () => {
      window.clearTimeout(premier);
      window.clearInterval(t);
    };
  }, [lireVues]);

  const recharger = useCallback(() => {
    setChargement(true);
    void lireVues();
  }, [lireVues]);

  const donnees: DonneesPilotage | null = useMemo(() => (vues ? pilotageBase(vues, Number(zone)) : null), [vues, zone]);

  const options = vues ? zonesBase(vues) : [{ valeur: "0", libelle: "Toutes les zones" }];
  return { donnees, options, erreur, chargement, recharger, auJour };
}

function Infobulle({ titre, valeur, detail }: { titre: string; valeur: string; detail?: string }) {
  return (
    <div className="rounded-md border border-line bg-card px-3 py-2 text-sm shadow-lg">
      <p className="text-xs text-muted">{titre}</p>
      <p className="font-semibold">{valeur}</p>
      {detail && <p className="text-xs text-muted">{detail}</p>}
    </div>
  );
}

export default function Pilotage() {
  const c = couleursGraphe(useSombre());
  const [zone, setZone] = useState<string>("0");
  const [vue, setVue] = useState<"graphe" | "tableau" | "carte">("graphe");
  const { donnees: d, options, erreur, chargement, recharger, auJour } = useDonneesPilotage(zone);
  const lieu = useStore((s) => s.session?.lieu ?? "");

  const axe = { tick: { fontSize: 12, fill: c.axe }, axisLine: false, tickLine: false } as const;
  const niveau = (v: number) => (v >= CIBLE ? { l: "Bon", t: "ok" as const } : v >= 75 ? { l: "Moyen", t: "warn" as const } : { l: "En difficulté", t: "danger" as const });

  return (
    <>
      <EntetePage
        titre="Tableau de bord"
        description={
          <span className="first-letter:uppercase">
            {dateLongue(auJour)} · {lieu ? `${lieu} · ` : ""}données anonymes, agrégées par zone
          </span>
        }
        ariane={[{ libelle: "Pilotage" }, { libelle: "Tableau de bord" }]}
        actions={
          <>
            <Selecteur value={zone} onChange={(e) => setZone(e.target.value)} className="w-60" aria-label="Zone">
              {options.map((o) => (
                <option key={o.valeur} value={o.valeur}>
                  {o.libelle}
                </option>
              ))}
            </Selecteur>
            <Bouton
              variante="secondaire"
              icone={Download}
              disabled={!d}
              onClick={() => d && exporterCsv(d, options.find((o) => o.valeur === zone)?.libelle ?? "", auJour, lieu)}
            >
              Exporter
            </Bouton>
          </>
        }
      />

      {erreur && (
        <div className="mb-4 flex items-center gap-2 rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-[0.88rem] text-danger">
          <AlertTriangle size={16} className="shrink-0" />
          <span className="flex-1">Les indicateurs de la base sont indisponibles. {erreur}</span>
          <button onClick={recharger} className="inline-flex items-center gap-1 font-medium underline">
            <RefreshCw size={14} /> Réessayer
          </button>
        </div>
      )}

      {/* Urgences vitales signalées par les garderies : avant les indicateurs. */}
      <AlertesGraves />

      {!d ? (
        <div className="card px-4 py-10 text-center text-muted">{chargement ? "Chargement des indicateurs…" : "Aucun indicateur à afficher."}</div>
      ) : (
      <>
      <div className="mb-4 flex items-center gap-2 rounded-md border border-info/20 bg-info-soft px-3 py-2 text-[0.88rem] text-info">
        <Info size={16} className="shrink-0" /> Données de démonstration : {d.total} enfants fictifs.{" "}
        {d.source === "base" ? "Chiffres calculés par le moteur de règles, mis à jour toutes les 30 secondes." : ""} En dehors des alertes graves, aucune donnée nominative n&apos;est affichée ici.
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Indicateur libelle="Penta 3 à jour" valeur={`${Math.round(d.penta3.taux)} %`} sous={`${d.penta3.faits} enfants sur ${d.penta3.eligibles} · cible ${CIBLE} %`} icone={Syringe} ton={d.penta3.taux >= CIBLE ? "ok" : "warn"} />
        <Indicateur libelle="Abandon Penta 1 à 3" valeur={`${Math.round(d.abandon.taux)} %`} sous={`${d.abandon.perdus} enfants perdus en route`} icone={AlertTriangle} ton={d.abandon.taux <= 10 ? "ok" : "danger"} />
        <Indicateur libelle="Sans acte de naissance" valeur={`${Math.round(d.sansActe.taux)} %`} sous={`${d.sansActe.n} enfants à accompagner`} icone={FileX2} ton={d.sansActe.taux <= 10 ? "ok" : "warn"} />
        <Indicateur
          libelle={
            <span className="inline-flex items-center gap-1">
              Enfants à risque élevé <Aide>{AIDE_RISQUE}</Aide>
            </span>
          }
          valeur={d.risque.n}
          sous={`${Math.round(d.risque.taux)} % des enfants · score de 10 ou plus`}
          icone={ShieldAlert}
          ton={d.risque.taux <= 10 ? "ok" : d.risque.taux <= 25 ? "warn" : "danger"}
        />
        <div className="col-span-2 md:col-span-1 [&>*]:h-full">
          <Indicateur libelle="Vocaux écoutés" valeur={`${Math.round(d.ecoute.taux)} %`} sous={d.ecoute.detail} icone={Headphones} ton={d.ecoute.taux >= 70 ? "ok" : "warn"} />
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Carte>
            <CarteEntete titre={d.textes.zones} description={`Du plus faible au plus fort, cible ${CIBLE} %`} icone={MapPin} />
            <div className="px-3">
              <Onglets
                valeur={vue}
                onChange={setVue}
                onglets={[
                  { valeur: "graphe", libelle: "Graphique", icone: BarChart3 },
                  { valeur: "carte", libelle: "Carte", icone: IconeCarte },
                  { valeur: "tableau", libelle: "Tableau", icone: TableProperties },
                ]}
              />
            </div>
            {vue === "carte" ? (
              <CarteZones zones={d.zones} onChoisir={(id) => setZone(zone === String(id) ? "0" : String(id))} />
            ) : vue === "graphe" ? (
              <div className="px-2 py-3" style={{ height: Math.max(240, d.zones.length * 30 + 40) }}>
                <ResponsiveContainer>
                  <BarChart data={d.zones} layout="vertical" margin={{ left: 4, right: 40, top: 14, bottom: 0 }} barCategoryGap={5}>
                    <CartesianGrid horizontal={false} stroke={c.grille} />
                    <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v} %`} {...axe} />
                    <YAxis type="category" dataKey="q" width={112} {...axe} tick={{ fontSize: 12.5, fill: c.texte }} />
                    <ReferenceLine x={CIBLE} stroke={c.cible} strokeDasharray="4 4" label={{ value: "cible", position: "top", fontSize: 11, fill: c.axe }} />
                    <Tooltip cursor={{ fill: c.primaireDouce, opacity: 0.4 }} content={({ active, payload }) => {
                      const p = payload?.[0]?.payload as (typeof d.zones)[number] | undefined;
                      return active && p ? <Infobulle titre={p.q} valeur={`${p.penta3} % à jour`} detail={`${p.n} enfants · abandon ${p.abandon} % · sans acte ${p.sansActe} % · ${p.risque} à risque élevé`} /> : null;
                    }} />
                    <Bar dataKey="penta3" fill={c.primaire} radius={[0, 3, 3, 0]} maxBarSize={16} label={{ position: "right", fontSize: 11.5, fill: c.axe, formatter: (v: unknown) => `${v} %` }}>
                      {d.zones.map((q) => (
                        <Cell key={q.q} fill={c.primaire} fillOpacity={d.zones.some((z) => z.choisie) && !q.choisie ? 0.35 : 1} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <Tableau>
                <thead>
                  <tr>
                    <th>{d.source === "base" ? "Zone" : "Quartier"}</th>
                    <th className="text-right">Enfants</th>
                    <th className="text-right">Penta 3</th>
                    <th className="text-right">Abandon</th>
                    <th className="text-right">Sans acte</th>
                    <th className="text-right">
                      <span className="inline-flex items-center justify-end gap-1">
                        Risque élevé <Aide>{AIDE_RISQUE}</Aide>
                      </span>
                    </th>
                    <th className="text-right">{d.source === "base" ? "RDV manqués" : "Retards"}</th>
                    <th>Niveau</th>
                  </tr>
                </thead>
                <tbody>
                  {d.zones.map((q) => {
                    const n = niveau(q.penta3);
                    return (
                      <tr key={q.q} className={cn(q.choisie && "bg-brand-soft")}>
                        <td className="font-medium">{q.q}</td>
                        <td className="tnum text-right">{q.n}</td>
                        <td className="tnum text-right">{q.penta3} %</td>
                        <td className={cn("tnum text-right", q.abandon > 10 && "text-danger")}>{q.abandon} %</td>
                        <td className={cn("tnum text-right", q.sansActe > 15 && "text-warn")}>{q.sansActe} %</td>
                        <td className={cn("tnum text-right", q.n > 0 && q.risque / q.n > 0.25 && "font-semibold text-danger")}>{q.risque}</td>
                        <td className="tnum text-right">{q.retards}</td>
                        <td>
                          <Pastille ton={n.t} point taille="sm">
                            {n.l}
                          </Pastille>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Tableau>
            )}
          </Carte>

          <Carte>
            <CarteEntete titre="Couverture par vaccin" description={d.textes.vaccins} icone={Syringe} />
            <div className="h-60 px-2 py-3">
              <ResponsiveContainer>
                <BarChart data={d.antigenes} margin={{ left: -16, right: 8, top: 14, bottom: 0 }} barCategoryGap="30%">
                  <CartesianGrid vertical={false} stroke={c.grille} />
                  <XAxis dataKey="nom" interval={0} {...axe} />
                  <YAxis domain={[0, 100]} {...axe} />
                  <ReferenceLine y={CIBLE} stroke={c.cible} strokeDasharray="4 4" />
                  <Tooltip cursor={{ fill: c.primaireDouce, opacity: 0.4 }} content={({ active, payload }) => {
                    const p = payload?.[0]?.payload as (typeof d.antigenes)[number] | undefined;
                    return active && p ? <Infobulle titre={p.nom} valeur={`${p.taux} %`} detail={`${p.faits} sur ${p.eligibles} enfants`} /> : null;
                  }} />
                  <Bar dataKey="taux" fill={c.primaire} radius={[3, 3, 0, 0]} maxBarSize={30} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Carte>
        </div>

        <div className="space-y-4">
          <Carte>
            <CarteEntete titre="Évolution sur 12 mois" description={d.textes.courbe} icone={IconeCourbe} />
            <div className="h-52 px-2 py-3">
              <ResponsiveContainer>
                <LineChart data={d.courbe} margin={{ left: -18, right: 10, top: 8, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={c.grille} />
                  <XAxis dataKey="mois" interval={2} {...axe} />
                  <YAxis domain={[0, 100]} {...axe} />
                  <ReferenceLine y={CIBLE} stroke={c.cible} strokeDasharray="4 4" />
                  <Tooltip cursor={{ stroke: c.axe, strokeDasharray: "3 3" }} content={({ active, payload }) => {
                    const p = payload?.[0]?.payload as (typeof d.courbe)[number] | undefined;
                    return active && p ? <Infobulle titre={d.source === "base" ? `Échéances de ${p.mois}` : `Nés en ${p.mois}`} valeur={`${p.taux} %`} detail={d.source === "base" ? `${p.n} rendez-vous` : `${p.n} enfants`} /> : null;
                  }} />
                  <Line dataKey="taux" stroke={c.primaire} strokeWidth={2} dot={{ r: 3.5, fill: c.primaire, stroke: c.carte, strokeWidth: 2 }} activeDot={{ r: 5 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Carte>

          <Carte>
            <CarteEntete titre="Signaux à suivre" icone={AlertTriangle} />
            <ul className="divide-y divide-line">
              {[
                // Le total, puis le détail : la somme des lignes doit se lire sans calcul.
                { i: ShieldAlert, v: d.alertes, l: "alertes ouvertes au total (croissance, vaccin, acte de naissance)" },
                { i: Baby, v: d.signaux.enRetard, l: d.textes.enRetard },
                { i: Ruler, v: d.signaux.croissance, l: "enfants à surveiller ou à orienter pour la croissance" },
                { i: Headphones, v: d.signaux.reponses, l: d.signaux.reponsesDetail },
              ].map((x) => (
                <li key={x.l} className="flex items-center gap-3 px-4 py-2.5">
                  <x.i size={17} className="shrink-0 text-muted" />
                  <span className="tnum w-14 shrink-0 whitespace-nowrap text-[1.05rem] font-semibold">{x.v}</span>
                  <span className="text-[0.88rem] text-fg-soft">{x.l}</span>
                </li>
              ))}
            </ul>
          </Carte>

          <Carte>
            <CarteEntete
              titre="Dépistages aux âges clés"
              description="9, 18, 24, 36 et 48 mois : enfants dépistés parmi ceux en âge de l'être"
              icone={Sparkles}
            />
            <div className="space-y-3 px-4 py-3">
              <div className="flex items-baseline gap-2">
                <span className="tnum text-[1.65rem] font-semibold leading-none">{Math.round(d.depistages.taux)} %</span>
                <span className="text-[0.85rem] text-muted">
                  {d.depistages.depistes} enfants dépistés sur {d.depistages.eligibles}
                </span>
              </div>
              <Barre valeur={d.depistages.taux} ton={d.depistages.taux >= 70 ? "ok" : d.depistages.taux >= 40 ? "warn" : "danger"} />
              <ul className="space-y-1 text-[0.88rem] text-fg-soft">
                <li className="flex justify-between">
                  <span>Rien à signaler</span>
                  <span className="tnum font-medium text-fg">{d.depistages.ok}</span>
                </li>
                <li className="flex justify-between">
                  <span>À surveiller</span>
                  <span className="tnum font-medium text-fg">{d.depistages.aSurveiller}</span>
                </li>
                <li className="flex justify-between">
                  <span>À orienter</span>
                  <span className="tnum font-medium text-fg">{d.depistages.aOrienter}</span>
                </li>
                <li className="flex justify-between">
                  <span>dont vus par le spécialiste</span>
                  <span className="tnum font-medium text-fg">{d.depistages.specialisteVu}</span>
                </li>
                <li className="flex justify-between text-muted">
                  <span>Dépistages des 30 derniers jours</span>
                  <span className="tnum">{d.depistages.derniers30j}</span>
                </li>
              </ul>
            </div>
          </Carte>

          <Carte>
            <CarteEntete titre="Écoute des messages" description="Vocaux écoutés par la famille, par type de message" icone={Headphones} />
            {d.ecouteParType.length ? (
              <ul className="space-y-2.5 px-4 py-3">
                {d.ecouteParType.slice(0, 10).map((e) => (
                  <li key={e.code}>
                    <div className="mb-1 flex justify-between gap-2 text-[0.85rem]">
                      <span className="truncate">{typeMessage(e.code)}</span>
                      <span className="tnum shrink-0 text-muted">
                        {Math.round(e.taux)} % · {e.ecoutes}/{e.envoyes}
                      </span>
                    </div>
                    <Barre valeur={e.taux} ton={e.taux >= 70 ? "ok" : e.taux >= 50 ? "warn" : "danger"} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-6 text-center text-[0.88rem] text-muted">Aucun message envoyé.</p>
            )}
          </Carte>

          <Link href="/pilotage/annonces" className="card group flex items-center gap-3 px-4 py-3 transition-colors hover:border-primary-400">
            <span className="grid size-9 place-items-center rounded-md bg-accent-400 text-dark-950">
              <Megaphone size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">Envoyer une annonce vocale</span>
              <span className="block text-[0.85rem] text-muted">Campagne, vitamine A, journée de santé, en éwé</span>
            </span>
            <ChevronRight size={16} className="text-muted group-hover:text-brand-fg" />
          </Link>
        </div>
      </div>
      </>
      )}
    </>
  );
}
