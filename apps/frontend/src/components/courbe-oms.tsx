"use client";

// Courbes de croissance de l'OMS, dessinées comme les fiches PCIME du Togo (« Normes OMS de
// croissance de l'enfant », de la naissance à 5 ans, valeurs du z) : cadre rose pour les filles,
// bleu pour les garçons ; grille fine ; sept lignes de z (0 en vert, ±1 en orange, ±2 en rouge,
// ±3 en noir) étiquetées à droite ; cassure à 2 ans (taille, IMC) ou à 87 cm (poids pour la
// taille couchée/debout) ; points de l'enfant reliés dans l'ordre des mesures.
// Références : donnees_sante/sources/courbes de croissance.pdf, fiches fournies par Gerson.

import { BookOpen, Info } from "lucide-react";
import { ageMois, dateCourte, libelleAge } from "@/lib/dates";
import { categorieOMS, conduite, evolution, INDICATEURS_OMS, mesuresLues, positionZ, type Gravite } from "@/lib/lecture-oms";
import { LIGNES_Z, pointOMS, referenceOMS, SEUIL_DEBOUT_CM, zOMS, type IndicateurOMS, type Segment } from "@/lib/oms";
import type { Enfant } from "@/lib/types";
import { Pastille, type Ton } from "./ui";

/** Couleurs des fiches OMS / PCIME. */
export const COULEUR_LIGNE: Record<(typeof LIGNES_Z)[number], string> = {
  3: "#1a1a1a",
  2: "#e2402a",
  1: "#f39200",
  0: "#00965e",
  [-1]: "#f39200",
  [-2]: "#e2402a",
  [-3]: "#1a1a1a",
} as Record<(typeof LIGNES_Z)[number], string>;
const CADRE = { F: "#c94f82", M: "#008fd1" };
const POINT = "#1d4ed8";

// Géométrie (unités du viewBox).
const L = 960;
const H = 600;
const G = 64; // marge gauche du cadre (graduations)
const D = 900; // bord droit de la zone blanche
const XR = 856; // fin des courbes ; au-delà, la colonne des étiquettes de z
const HAUT = 18;
const BAS = 512;

/** Pas des graduations : étiquettes (pas) et lignes fines (fin), selon la mesure. */
const PAS_Y: Record<IndicateurOMS, { pas: number; fin: number }> = {
  poids_age: { pas: 2, fin: 0.5 },
  taille_age: { pas: 5, fin: 1 },
  imc_age: { pas: 1, fin: 0.2 },
  poids_taille: { pas: 2, fin: 0.5 },
};

/** Courbe lissée passant par les points (Catmull-Rom), comme le trait continu des fiches. */
function chemin(points: [number, number][]): string {
  if (!points.length) return "";
  let d = `M${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

/** Étiquettes de z à droite, écartées si elles se chevauchent. */
function placerEtiquettes(ys: { z: (typeof LIGNES_Z)[number]; y: number }[], ecartMin = 13) {
  const tries = [...ys].sort((a, b) => a.y - b.y);
  for (let i = 1; i < tries.length; i++) {
    if (tries[i].y - tries[i - 1].y < ecartMin) tries[i].y = tries[i - 1].y + ecartMin;
  }
  return tries;
}

const nombre = (v: number, chiffres = 1) => v.toLocaleString("fr-FR", { maximumFractionDigits: chiffres });

export function CourbeOMS({ enfant, auJour, indicateur }: { enfant: Enfant; auJour: string; indicateur: IndicateurOMS }) {
  const infos = INDICATEURS_OMS[indicateur];
  const parAge = indicateur !== "poids_taille";
  const segments: Segment[] = referenceOMS(indicateur, enfant.sexe);
  const cadre = CADRE[enfant.sexe];

  // Mesures de l'enfant sur cette courbe, dans l'ordre (le point est relié au précédent).
  const mesures = [...enfant.pesees]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((p) => ({ p, pt: pointOMS(indicateur, enfant.naissance, p), z: zOMS(indicateur, enfant.sexe, enfant.naissance, p) }))
    .filter((m): m is typeof m & { pt: { x: number; y: number } } => m.pt !== null);
  const [x0, x1] = parAge ? [0, 60] : [45, 120];
  const dansLaCourbe = mesures.filter((m) => m.pt.x >= x0 && m.pt.x <= x1);
  const horsCourbe = mesures.length - dansLaCourbe.length;

  // Échelle verticale : celle des fiches (lignes -3 à +3), élargie si une mesure en sort.
  const { pas, fin } = PAS_Y[indicateur];
  const valeurs = [...segments.flatMap((s) => s.lignes.flatMap((l) => [l.sd[-3], l.sd[3]])), ...dansLaCourbe.map((m) => m.pt.y)];
  // Un peu de place sous la ligne -3 (comme sur les fiches), jamais sous zéro.
  const y0 = valeurs.length ? Math.max(0, Math.floor((Math.min(...valeurs) - pas * 0.25) / pas) * pas) : 0;
  const y1 = valeurs.length ? Math.ceil(Math.max(...valeurs) / pas) * pas + pas : 10;

  const sx = (x: number) => G + ((x - x0) / (x1 - x0)) * (XR - G);
  const sy = (y: number) => BAS - ((y - y0) / (y1 - y0)) * (BAS - HAUT);

  // Grille : traits fins, moyens (graduations), forts (années, cassure).
  const verticales: { x: number; force: 0 | 1 | 2 }[] = [];
  if (parAge) {
    for (let m = 0; m <= 60; m++) verticales.push({ x: m, force: m % 12 === 0 ? 2 : 0 });
  } else {
    for (let c = 45; c <= 120; c++) verticales.push({ x: c, force: c === SEUIL_DEBOUT_CM ? 2 : c % 5 === 0 ? 1 : 0 });
  }
  const horizontales: { y: number; force: 0 | 1 }[] = [];
  for (let v = y0; v <= y1 + 1e-9; v = Math.round((v + fin) * 100) / 100) {
    horizontales.push({ y: v, force: Math.abs(v / pas - Math.round(v / pas)) < 1e-6 ? 1 : 0 });
  }
  const trait = [
    { stroke: "#d4d4d4", w: 0.6 },
    { stroke: "#9b9b9b", w: 0.9 },
    { stroke: "#4b4b4b", w: 1.8 },
  ];

  // Étiquettes de z au bout de la dernière partie de la courbe.
  const dernier = segments[segments.length - 1]?.lignes.at(-1);
  const etiquettes = dernier ? placerEtiquettes(LIGNES_Z.map((z) => ({ z, y: sy(dernier.sd[z]) }))) : [];

  const ageAujourdhui = ageMois(enfant.naissance, auJour);
  const sexe = enfant.sexe === "F" ? "FILLES" : "GARÇONS";

  return (
    <figure className="overflow-hidden rounded-md border border-line bg-white text-[#1a1a1a]">
      <figcaption className="px-4 pb-2 pt-3">
        <p className="text-[1.15rem] font-bold leading-tight underline decoration-2 underline-offset-4" style={{ color: cadre }}>
          {infos.titre}&nbsp;&nbsp;{sexe}
        </p>
        <p className="mt-1 text-[0.85rem] text-[#333]">De la naissance à 5 ans (valeurs du z)</p>
      </figcaption>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${L} ${H}`} className="h-auto w-full min-w-[680px]" role="img" aria-label={`${infos.titre} ${sexe.toLowerCase()}, de la naissance à 5 ans, valeurs du z, avec les mesures de ${enfant.prenom}`}>
          <rect x={0} y={0} width={L} height={H} fill={cadre} />
          <rect x={G} y={HAUT} width={D - G} height={BAS - HAUT} fill="#ffffff" />

          {/* Grille */}
          {horizontales.map((h) => (
            <line key={`h${h.y}`} x1={G} x2={XR} y1={sy(h.y)} y2={sy(h.y)} stroke={trait[h.force].stroke} strokeWidth={trait[h.force].w} />
          ))}
          {verticales.map((v) => (
            <line key={`v${v.x}`} x1={sx(v.x)} x2={sx(v.x)} y1={HAUT} y2={BAS} stroke={trait[v.force].stroke} strokeWidth={trait[v.force].w} />
          ))}
          <rect x={G} y={HAUT} width={D - G} height={BAS - HAUT} fill="none" stroke="#4b4b4b" strokeWidth={1.2} />

          {/* Graduations verticales, des deux côtés */}
          {horizontales
            .filter((h) => h.force === 1)
            .map((h) => (
              <g key={`gy${h.y}`} fill="#ffffff" fontSize={12} fontWeight={700}>
                <text x={G - 8} y={sy(h.y) + 4} textAnchor="end">
                  {nombre(h.y)}
                </text>
                <text x={D + 8} y={sy(h.y) + 4}>
                  {nombre(h.y)}
                </text>
              </g>
            ))}
          <text x={22} y={(HAUT + BAS) / 2} transform={`rotate(-90 22 ${(HAUT + BAS) / 2})`} textAnchor="middle" fill="#ffffff" fontSize={15} fontWeight={700}>
            {infos.axeY}
          </text>

          {/* Graduations horizontales */}
          {parAge ? (
            <g fill="#ffffff">
              <text x={G - 6} y={BAS + 15} textAnchor="end" fontSize={10} fontWeight={700}>
                Mois
              </text>
              {verticales
                .filter((v) => v.x % 12 !== 0 && v.x % 2 === 0)
                .map((v) => (
                  <text key={`gm${v.x}`} x={sx(v.x)} y={BAS + 15} textAnchor="middle" fontSize={10} fontWeight={700}>
                    {v.x % 12}
                  </text>
                ))}
              {[0, 12, 24, 36, 48, 60].map((m) => (
                <text key={`an${m}`} x={sx(m)} y={BAS + 33} textAnchor={m === 0 ? "start" : m === 60 ? "end" : "middle"} fontSize={14} fontWeight={700}>
                  {m === 0 ? "Naissance" : m === 12 ? "1 an" : `${m / 12} ans`}
                </text>
              ))}
            </g>
          ) : (
            <g fill="#ffffff" fontSize={12} fontWeight={700}>
              {verticales
                .filter((v) => v.x % 5 === 0)
                .map((v) => (
                  <text key={`gc${v.x}`} x={sx(v.x)} y={BAS + 17} textAnchor="middle">
                    {v.x}
                  </text>
                ))}
            </g>
          )}
          <text x={(G + XR) / 2} y={H - 22} textAnchor="middle" fill="#ffffff" fontSize={15} fontWeight={700}>
            {infos.axeX}
          </text>

          {/* Lignes de z de l'OMS */}
          {segments.map((s, i) =>
            LIGNES_Z.map((z) => (
              <path
                key={`s${i}z${z}`}
                d={chemin(s.lignes.map((l) => [sx(l.x), sy(l.sd[z])]))}
                fill="none"
                stroke={COULEUR_LIGNE[z]}
                strokeWidth={z === 0 ? 2 : 1.6}
              />
            )),
          )}
          {etiquettes.map((e) => (
            <text key={`e${e.z}`} x={XR + 14} y={e.y + 5} fill={COULEUR_LIGNE[e.z]} fontSize={15} fontWeight={600}>
              {e.z}
            </text>
          ))}
          {!segments.length && (
            <text x={(G + XR) / 2} y={(HAUT + BAS) / 2} textAnchor="middle" fontSize={15} fill="#555">
              Tables OMS absentes : les lignes de z ne peuvent pas être tracées.
            </text>
          )}

          {/* Âge de l'enfant aujourd'hui */}
          {parAge && ageAujourdhui <= 60 && (
            <g>
              <line x1={sx(ageAujourdhui)} x2={sx(ageAujourdhui)} y1={HAUT} y2={BAS} stroke={POINT} strokeDasharray="4 4" strokeWidth={1} opacity={0.6} />
              <text x={sx(ageAujourdhui) + 4} y={HAUT + 12} fontSize={11} fill={POINT}>
                aujourd&apos;hui
              </text>
            </g>
          )}

          {/* Mesures de l'enfant, reliées dans l'ordre */}
          {dansLaCourbe.length > 1 && (
            <polyline
              points={dansLaCourbe.map((m) => `${sx(m.pt.x).toFixed(1)},${sy(m.pt.y).toFixed(1)}`).join(" ")}
              fill="none"
              stroke={POINT}
              strokeWidth={2.2}
              strokeLinejoin="round"
            />
          )}
          {dansLaCourbe.map((m) => (
            <circle key={m.p.date} cx={sx(m.pt.x)} cy={sy(m.pt.y)} r={5} fill={POINT} stroke="#ffffff" strokeWidth={1.8}>
              <title>
                {`${dateCourte(m.p.date)} · ${libelleAge(enfant.naissance, m.p.date)} · ${parAge ? `${nombre(m.pt.y)} ${infos.unite}` : `${nombre(m.pt.y)} kg pour ${nombre(m.pt.x)} cm`}${m.z !== null ? ` · z ${nombre(m.z)}` : ""}`}
              </title>
            </circle>
          ))}
        </svg>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 text-[0.78rem] text-[#444]">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-full" style={{ background: POINT }} /> Mesures de {enfant.prenom}, reliées dans l&apos;ordre
          </span>
          {!parAge && <span>Couché sous {SEUIL_DEBOUT_CM} cm, debout à partir de {SEUIL_DEBOUT_CM} cm (trait vertical).</span>}
          {parAge && indicateur !== "poids_age" && <span>Taille couchée jusqu&apos;à 2 ans, debout ensuite (cassure à 2 ans).</span>}
          {horsCourbe > 0 && <span>{horsCourbe} mesure{horsCourbe > 1 ? "s" : ""} hors de la courbe (après 5 ans ou taille hors des tables).</span>}
        </span>
        <span className="italic">Normes OMS de croissance de l&apos;enfant</span>
      </div>
    </figure>
  );
}

const TON_GRAVITE: Record<Gravite, Ton> = { normal: "ok", risque: "info", surveiller: "warn", orienter: "danger" };

/**
 * Lecture de la courbe pour la dernière mesure : position par rapport aux lignes de z,
 * interprétation de l'OMS (pour l'agent de santé), conduite de l'application, allure de la courbe.
 */
export function LectureCourbe({ enfant, indicateur, interpretation }: { enfant: Enfant; indicateur: IndicateurOMS; interpretation: boolean }) {
  const lues = mesuresLues(indicateur, enfant);
  const der = lues.at(-1);
  if (!der) {
    return (
      <p className="flex items-start gap-2 rounded-md bg-card-muted px-3 py-2.5 text-[0.88rem] text-muted">
        <Info size={16} className="mt-0.5 shrink-0" />
        {indicateur === "poids_age"
          ? "Aucune mesure de poids avant 5 ans."
          : `Aucune taille mesurée : notez la taille à la prochaine pesée (couché avant 2 ans ou sous ${SEUIL_DEBOUT_CM} cm, debout ensuite).`}
      </p>
    );
  }
  const cat = categorieOMS(indicateur, der.z);
  const action = conduite(indicateur, der.z);
  const evo = evolution(indicateur, enfant);
  return (
    <div className="space-y-2.5 rounded-md border border-line px-3 py-3 text-[0.9rem]">
      <p>
        <span className="font-semibold">Dernière mesure ({dateCourte(der.date)}) :</span> point {positionZ(der.z)}, z-score {nombre(der.z)}.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {interpretation && (
          <span className="flex items-center gap-1.5">
            <span className="text-[0.82rem] text-muted">Interprétation OMS</span>
            <Pastille ton={TON_GRAVITE[cat.gravite]} point>
              {cat.libelle}
            </Pastille>
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="text-[0.82rem] text-muted">Conduite</span>
          <Pastille ton={TON_GRAVITE[action.gravite]} point>
            {action.libelle}
          </Pastille>
        </span>
      </div>
      {evo && (
        <p className="text-fg-soft">
          <span className="font-semibold text-fg">Allure de la courbe :</span> {evo.texte}
        </p>
      )}
      {indicateur === "poids_taille" && (
        <p className="text-[0.82rem] text-muted">Le poids pour la taille n&apos;entre pas encore dans les alertes de l&apos;application : seuils d&apos;action à confirmer par le référent médical.</p>
      )}
    </div>
  );
}

/** Rappel de la lecture des courbes de l'OMS (formation PCIME), replié par défaut. */
export function AideLectureOMS() {
  const lignes: [string, string, string, string, string][] = [
    ["Au-dessus de 3", "Très grand (rarement un problème)", "Problème de croissance possible*", "Obèse", "Obèse"],
    ["Au-dessus de 2", "Normal", "Problème de croissance possible*", "Surpoids", "Surpoids"],
    ["Au-dessus de 1", "Normal", "Problème de croissance possible*", "Risque possible de surpoids", "Risque possible de surpoids"],
    ["Entre 1 et -2", "Normal", "Normal", "Normal", "Normal"],
    ["En dessous de -2", "Retard de croissance", "Insuffisance pondérale", "Émacié", "Émacié"],
    ["En dessous de -3", "Retard de croissance sévère", "Insuffisance pondérale sévère", "Sévèrement émacié", "Sévèrement émacié"],
  ];
  return (
    <details className="rounded-md border border-line px-3 py-2 text-[0.88rem]">
      <summary className="flex cursor-pointer items-center gap-2 font-medium">
        <BookOpen size={15} className="text-muted" /> Comment lire une courbe de l&apos;OMS
      </summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-fg-soft">
        <li>Marquer le point : l&apos;âge et la mesure (ou la taille et le poids).</li>
        <li>Relier le point au point précédent.</li>
        <li>Lire la position du point par rapport aux lignes de z ; un point exactement sur une ligne est classé dans la catégorie la moins grave.</li>
        <li>Comparer l&apos;allure de la courbe aux lignes de référence : une courbe qui croise une ligne, une chute ou une montée brutale, ou une courbe plate, sont des signes à expliquer.</li>
      </ol>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[560px] border-collapse text-[0.82rem]">
          <thead>
            <tr className="text-left">
              <th className="border border-line px-2 py-1">z-score</th>
              <th className="border border-line px-2 py-1">Taille pour l&apos;âge</th>
              <th className="border border-line px-2 py-1">Poids pour l&apos;âge</th>
              <th className="border border-line px-2 py-1">Poids pour la taille</th>
              <th className="border border-line px-2 py-1">IMC pour l&apos;âge</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l[0]}>
                {l.map((c, i) => (
                  <td key={i} className={i === 0 ? "border border-line px-2 py-1 font-medium" : "border border-line px-2 py-1"}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[0.8rem] text-muted">
        * Un enfant dont le poids pour l&apos;âge est au-dessus de 1 peut avoir un problème de croissance : l&apos;évaluer avec le poids pour la taille ou l&apos;IMC pour
        l&apos;âge. Conduite de l&apos;application (référent médical) : à surveiller sous -2, à orienter sous -3, IMC au-dessus de 2 à surveiller.
      </p>
    </details>
  );
}
