"use client";

import { useMemo, useState } from "react";
import type { LigneZone } from "@/lib/pilotage";
import { couleursGraphe, useSombre } from "@/lib/prefs";
import { cn } from "@/lib/utils";

/**
 * Carte schématique des zones du district : un cercle par zone, à la position approximative du
 * quartier (sql/22_tableau_de_bord.sql), de la taille du nombre d'enfants suivis, de la couleur
 * de l'indicateur choisi. Aucun fond de carte chargé depuis Internet (fonctionne hors ligne),
 * aucune donnée nominative.
 */

type Indicateur = "penta3" | "abandon" | "sansActe" | "risque";

const INDICATEURS: { v: Indicateur; l: string; unite: string; niveau: (z: LigneZone) => "ok" | "warn" | "danger"; valeur: (z: LigneZone) => number }[] = [
  { v: "penta3", l: "Penta 3 à jour", unite: "%", valeur: (z) => z.penta3, niveau: (z) => (z.penta3 >= 90 ? "ok" : z.penta3 >= 75 ? "warn" : "danger") },
  { v: "abandon", l: "Abandon Penta 1 à 3", unite: "%", valeur: (z) => z.abandon, niveau: (z) => (z.abandon <= 10 ? "ok" : z.abandon <= 20 ? "warn" : "danger") },
  { v: "sansActe", l: "Sans acte de naissance", unite: "%", valeur: (z) => z.sansActe, niveau: (z) => (z.sansActe <= 10 ? "ok" : z.sansActe <= 20 ? "warn" : "danger") },
  {
    v: "risque",
    l: "Enfants à risque élevé",
    unite: "%",
    valeur: (z) => (z.n ? Math.round((z.risque / z.n) * 100) : 0),
    niveau: (z) => {
      const p = z.n ? (z.risque / z.n) * 100 : 0;
      return p <= 10 ? "ok" : p <= 25 ? "warn" : "danger";
    },
  },
];

const L = 640;
const H = 380;
const MARGE = 56;

export function CarteZones({ zones, onChoisir }: { zones: LigneZone[]; onChoisir?: (id: number) => void }) {
  const c = couleursGraphe(useSombre());
  const [ind, setInd] = useState<Indicateur>("penta3");
  const def = INDICATEURS.find((i) => i.v === ind)!;
  const placees = zones.filter((z) => z.lat !== null && z.lng !== null);
  const sansPosition = zones.filter((z) => z.lat === null || z.lng === null);

  // Projection simple (équirectangulaire) : à cette échelle (quelques kilomètres), elle suffit.
  const proj = useMemo(() => {
    if (!placees.length) return null;
    const lats = placees.map((z) => z.lat!);
    const lngs = placees.map((z) => z.lng!);
    const [la0, la1] = [Math.min(...lats), Math.max(...lats)];
    const [lo0, lo1] = [Math.min(...lngs), Math.max(...lngs)];
    const dLat = Math.max(la1 - la0, 0.02);
    const dLng = Math.max(lo1 - lo0, 0.02);
    // Même échelle en latitude et en longitude (proche de l'équateur, cos(lat) ≈ 1).
    // En bas, la place du nom de la zone la plus au sud, puis le littoral.
    const k = Math.min((L - 2 * MARGE) / dLng, (H - 2 * MARGE - 60) / dLat);
    const x0 = (L - k * dLng) / 2;
    const y0 = (H - 60 - k * dLat) / 2;
    return { x: (lng: number) => x0 + (lng - lo0) * k, y: (lat: number) => y0 + (la1 - lat) * k, yMer: y0 + dLat * k + 58 };
  }, [placees]);

  const maxN = Math.max(1, ...zones.map((z) => z.n));
  const rayon = (n: number) => 10 + 22 * Math.sqrt(n / maxN);
  const couleur = { ok: c.ok, warn: c.warn, danger: c.danger };

  return (
    <div>
      <div className="flex flex-wrap gap-1.5 px-4 pt-3">
        {INDICATEURS.map((i) => (
          <button
            key={i.v}
            onClick={() => setInd(i.v)}
            className={cn(
              "rounded-md border px-2.5 py-1 text-[0.82rem]",
              ind === i.v ? "border-primary-600 bg-brand-soft font-medium text-brand-fg" : "border-line-strong text-fg-soft hover:bg-card-muted",
            )}
          >
            {i.l}
          </button>
        ))}
      </div>
      {proj ? (
        <svg viewBox={`0 0 ${L} ${H}`} className="h-auto w-full" role="img" aria-label={`Carte des zones : ${def.l}`}>
          {/* Le littoral de Lomé, au sud des quartiers. */}
          <rect x={0} y={Math.min(proj.yMer, H - 30)} width={L} height={H} fill={c.mer} />
          <text x={L - 12} y={H - 10} textAnchor="end" fontSize={11} fill={c.axe} fontStyle="italic">
            Océan Atlantique
          </text>
          {placees.map((z) => {
            const x = proj.x(z.lng!);
            const y = proj.y(z.lat!);
            const r = rayon(z.n);
            return (
              <g key={z.id} className={onChoisir ? "cursor-pointer" : undefined} onClick={() => onChoisir?.(z.id)}>
                <title>{`${z.q} : ${def.valeur(z)} ${def.unite} · ${z.n} enfants · Penta 3 ${z.penta3} % · abandon ${z.abandon} % · sans acte ${z.sansActe} % · ${z.risque} à risque élevé`}</title>
                <circle cx={x} cy={y} r={r} fill={couleur[def.niveau(z)]} fillOpacity={z.choisie ? 0.9 : 0.55} stroke={couleur[def.niveau(z)]} strokeWidth={z.choisie ? 3 : 1.5} />
                <text x={x} y={y + 4} textAnchor="middle" fontSize={12} fontWeight={600} fill={c.texte}>
                  {def.valeur(z)} {def.unite}
                </text>
                <text x={x} y={y + r + 14} textAnchor="middle" fontSize={11.5} fill={c.texte}>
                  {z.q}
                </text>
              </g>
            );
          })}
        </svg>
      ) : (
        <p className="px-4 py-8 text-center text-[0.9rem] text-muted">Aucune zone n&apos;a encore de position sur la carte.</p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: c.ok }} /> Bon
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: c.warn }} /> Moyen
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: c.danger }} /> En difficulté
        </span>
        <span>Taille du cercle : nombre d&apos;enfants suivis. Positions approximatives des quartiers.</span>
        {sansPosition.length > 0 && <span>Pas encore placées : {sansPosition.map((z) => z.q).join(", ")}.</span>}
      </div>
    </div>
  );
}
