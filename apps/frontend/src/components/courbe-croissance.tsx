"use client";

import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ageMois, dateCourte } from "@/lib/dates";
import {
  bandePoidsTaille,
  courbePoidsTaille,
  courbeReference,
  courbeTaille,
  tablesPoidsTailleDisponibles,
  zScore,
  zScorePoidsTaille,
  zScoreTaille,
} from "@/lib/oms";
import { couleursGraphe, useSombre } from "@/lib/prefs";
import type { Enfant } from "@/lib/types";

/** Les trois courbes OMS du dossier : poids pour l'âge, taille pour l'âge, poids pour la taille. */
export type IndicateurCourbe = "poids" | "taille" | "poids_taille";

type Ref = { x: number; m3: number; m2: number; med: number; p2: number; p3: number };
type Point = { x: number; y: number; z: number | null; date: string; lieu: string; poids: number; taille?: number };

function donnees(enfant: Enfant, auJour: string, indicateur: IndicateurCourbe) {
  const age = ageMois(enfant.naissance, auJour);
  if (indicateur === "poids_taille") {
    // Couché avant 2 ans (longueur), debout ensuite (taille), comme les tables de l'OMS.
    const bande = bandePoidsTaille(age);
    const ref: Ref[] = courbePoidsTaille(enfant.sexe, bande).map((r) => ({ x: r.cm, m3: r.m3, m2: r.m2, med: r.med, p2: r.p2, p3: r.p3 }));
    const points: Point[] = enfant.pesees
      .filter((p) => p.tailleCm && bandePoidsTaille(ageMois(enfant.naissance, p.date)) === bande)
      .map((p) => ({
        x: p.tailleCm!,
        y: p.poidsKg,
        z: zScorePoidsTaille(enfant.sexe, ageMois(enfant.naissance, p.date), p.tailleCm!, p.poidsKg),
        date: p.date,
        lieu: p.lieu,
        poids: p.poidsKg,
        taille: p.tailleCm,
      }));
    const xs = [...ref.map((r) => r.x), ...points.map((p) => p.x)];
    const min = Math.floor(Math.min(...xs) / 5) * 5;
    const max = Math.ceil(Math.max(...xs) / 5) * 5;
    return { ref, points, domaine: [min, max] as [number, number], pas: max - min > 40 ? 10 : 5, uniteX: "cm", uniteY: " kg", disponible: tablesPoidsTailleDisponibles(enfant.sexe, bande) };
  }
  const jusqua = age < 21 ? 24 : Math.min(60, Math.ceil((age + 6) / 6) * 6);
  const brut = indicateur === "taille" ? courbeTaille(enfant.sexe, jusqua) : courbeReference(enfant.sexe, jusqua);
  const ref: Ref[] = brut.map((r) => ({ x: r.mois, m3: r.m3, m2: r.m2, med: r.med, p2: r.p2, p3: r.p3 }));
  const points: Point[] = enfant.pesees
    .filter((p) => (indicateur === "taille" ? !!p.tailleCm : true))
    .map((p) => {
      const mois = Math.round(ageMois(enfant.naissance, p.date) * 100) / 100;
      const y = indicateur === "taille" ? p.tailleCm! : p.poidsKg;
      return {
        x: mois,
        y,
        z: indicateur === "taille" ? zScoreTaille(enfant.sexe, mois, y) : zScore(enfant.sexe, mois, y),
        date: p.date,
        lieu: p.lieu,
        poids: p.poidsKg,
        taille: p.tailleCm,
      };
    });
  return { ref, points, domaine: [0, jusqua] as [number, number], pas: jusqua <= 24 ? 3 : 6, uniteX: "m", uniteY: indicateur === "taille" ? " cm" : " kg", disponible: true };
}

export function CourbeCroissance({ enfant, auJour, indicateur = "poids" }: { enfant: Enfant; auJour: string; indicateur?: IndicateurCourbe }) {
  const c = couleursGraphe(useSombre());
  const d = donnees(enfant, auJour, indicateur);
  if (!d.disponible) {
    return (
      <p className="rounded-md bg-card-muted px-4 py-8 text-center text-[0.9rem] text-muted">
        Tables OMS « poids pour la taille » à fournir par le référent médical (voir donnees_sante/README.md). Les mesures de poids et de taille sont déjà
        enregistrées : la courbe s&apos;affichera dès que les tables seront chargées.
      </p>
    );
  }
  const ref = d.ref.map((r) => ({
    x: r.x,
    zoneOrienter: [0, r.m3] as [number, number],
    zoneSurveiller: [r.m3, r.m2] as [number, number],
    zoneNormale: [r.m2, r.p2] as [number, number],
    m3: r.m3,
    m2: r.m2,
    med: r.med,
    p2: r.p2,
    p3: r.p3,
  }));
  const data = [...ref, ...d.points.map((p) => ({ ...p, valeur: p.y }))].sort((a, b) => a.x - b.x);
  const [debut, fin] = d.domaine;
  const axe = { tick: { fontSize: 12, fill: c.axe }, axisLine: false, tickLine: false } as const;

  return (
    <div className="h-72 w-full sm:h-80">
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 10, right: 12, bottom: 4, left: -14 }}>
          <CartesianGrid stroke={c.grille} strokeDasharray="3 4" vertical={false} />
          <XAxis
            dataKey="x"
            type="number"
            domain={[debut, fin]}
            ticks={Array.from({ length: Math.floor((fin - debut) / d.pas) + 1 }, (_, i) => debut + i * d.pas)}
            tickFormatter={(v) => `${v} ${d.uniteX}`}
            {...axe}
          />
          <YAxis unit={d.uniteY} width={58} domain={indicateur === "poids" ? [0, "auto"] : ["auto", "auto"]} {...axe} />
          <Area dataKey="zoneOrienter" stroke="none" fill={c.dangerDoux} fillOpacity={0.8} isAnimationActive={false} connectNulls />
          <Area dataKey="zoneSurveiller" stroke="none" fill={c.warnDoux} fillOpacity={0.9} isAnimationActive={false} connectNulls />
          <Area dataKey="zoneNormale" stroke="none" fill={c.normalDoux} fillOpacity={0.6} isAnimationActive={false} connectNulls />
          {(["m3", "m2", "p2", "p3"] as const).map((k) => (
            <Line key={k} dataKey={k} stroke={k === "m3" ? c.danger : k === "m2" ? c.warn : c.axe} strokeOpacity={0.6} strokeWidth={1} dot={false} isAnimationActive={false} connectNulls />
          ))}
          <Line dataKey="med" stroke={c.primaire} strokeDasharray="5 5" strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls />
          <Line
            dataKey="valeur"
            stroke={c.texte}
            strokeWidth={2}
            connectNulls
            dot={{ r: 4, fill: c.carte, stroke: c.texte, strokeWidth: 2 }}
            activeDot={{ r: 6, fill: c.texte, stroke: c.carte, strokeWidth: 2 }}
            animationDuration={900}
          />
          <Tooltip
            cursor={{ stroke: c.axe, strokeDasharray: "3 3" }}
            content={({ active, payload }) => {
              const p = payload?.find((x) => x.dataKey === "valeur")?.payload as Point | undefined;
              if (!active || !p?.date) return null;
              return (
                <div className="rounded-md border border-line bg-card px-3 py-2 text-sm shadow-lg">
                  <p className="font-semibold">
                    {p.poids.toLocaleString("fr-FR")} kg{p.taille ? ` · ${p.taille.toLocaleString("fr-FR")} cm` : ""}
                  </p>
                  <p className="text-xs text-muted">
                    {dateCourte(p.date)} · {p.lieu === "garderie" ? "garderie" : "centre de santé"}
                  </p>
                  {p.z !== null && <p className="text-xs text-muted">z-score {(Math.round(p.z * 10) / 10).toLocaleString("fr-FR")}</p>}
                </div>
              );
            }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LegendeCroissance() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted">
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-4 rounded-sm bg-primary-100 dark:bg-primary-900" /> Entre -2 et +2
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-4 rounded-sm bg-accent-200 dark:bg-[#3a2c18]" /> Sous -2 : à surveiller
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-4 rounded-sm bg-[#fbe2d5] dark:bg-[#3a2020]" /> Sous -3 : à orienter
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-0 w-4 border-t-2 border-dashed border-primary-600" /> Médiane
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-full border-2 border-fg bg-card" /> Mesures de l&apos;enfant
      </span>
    </div>
  );
}
