"use client";

// Problème d'un enfant à la garderie : les parents d'abord, l'agent de santé ensuite.
//
// Règle décidée par l'équipe (README_FINALE.md, 2 décembre) :
// - si la vie de l'enfant est en danger (il ne respire plus, fait des convulsions ou perd
//   connaissance), l'éducatrice appelle d'abord les secours, puis les parents ;
// - dans tous les autres cas, elle appelle d'abord les parents ;
// - l'agent de santé n'est alerté que si les parents ne répondent pas, s'ils sont d'accord
//   pour l'évacuation vers le centre de santé, ou si le problème continue.

import { AlertTriangle, BellRing, Check, CheckCircle2, Mic, Phone, PhoneCall, Siren, Stethoscope } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { heure } from "@/lib/dates";
import { useStore, type SuiteSignalement } from "@/lib/store";
import type { Enfant, Signalement, TypeProbleme } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Bouton, Carte, CarteEntete, Fenetre, Pastille } from "./ui";

/** Numéros de secours confirmés par l'équipe le 2 décembre. */
export const NUMEROS_SECOURS = [
  { numero: "118", libelle: "Sapeurs-pompiers" },
  { numero: "8200", libelle: "Numéro vert" },
] as const;

export const LIBELLE_PROBLEME: Record<TypeProbleme, string> = {
  fievre: "Fièvre",
  chute: "Chute ou blessure",
  digestif: "Vomissements ou diarrhée",
  alimentation: "Ne mange pas, ne boit pas",
  respiration: "Respire mal",
  comportement: "Pleure sans arrêt ou très abattu",
  autre: "Autre problème",
};

const LIBELLE_REPONSE: Record<NonNullable<Signalement["reponseParents"]>, string> = {
  viennent: "Les parents viennent chercher l'enfant",
  evacuation: "Les parents sont d'accord pour le centre de santé",
  pas_de_reponse: "Les parents ne répondent pas",
};

const LIBELLE_MOTIF: Record<NonNullable<Signalement["motifAgent"]>, string> = {
  pas_de_reponse: "parents injoignables",
  evacuation: "évacuation vers le centre",
  persiste: "le problème continue",
  urgence: "urgence vitale",
};

const tel = (numero: string) => `tel:${numero.replace(/[^\d+]/g, "")}`;

/** Signalements encore ouverts (pour un enfant, ou tous). */
export function useSignalementsOuverts(enfantId?: string) {
  const signalements = useStore((s) => s.signalements);
  return useMemo(() => signalements.filter((s) => !s.closLe && (!enfantId || s.enfantId === enfantId)), [signalements, enfantId]);
}

/* -------------------------------------------------- bouton de la fiche enfant */

export function BoutonSignaler({ enfant, className }: { enfant: Enfant; className?: string }) {
  const [ouvert, setOuvert] = useState(false);
  const ouverts = useSignalementsOuverts(enfant.id);
  const enCours = ouverts[0];
  return (
    <>
      <Bouton variante={enCours ? "secondaire" : "danger"} icone={enCours ? BellRing : AlertTriangle} onClick={() => setOuvert(true)} className={className}>
        {enCours ? "Suivre le signalement" : "Signaler un problème"}
      </Bouton>
      {ouvert && <FenetreSignalement enfant={enfant} signalementId={enCours?.id} onFermer={() => setOuvert(false)} />}
    </>
  );
}

/* --------------------------------------------------------- fenêtre complète */

export function FenetreSignalement({ enfant, signalementId, onFermer }: { enfant: Enfant; signalementId?: string; onFermer: () => void }) {
  const signaler = useStore((s) => s.signaler);
  const [id, setId] = useState<string | undefined>(signalementId);
  const sig = useStore((s) => s.signalements.find((x) => x.id === id));
  const [etape, setEtape] = useState<"danger" | "probleme">("danger");
  const [type, setType] = useState<TypeProbleme | null>(null);
  const [note, setNote] = useState("");
  const [enCours, setEnCours] = useState(false);

  const creer = async (probleme: { type: TypeProbleme; note?: string; dangerVital: boolean }) => {
    setEnCours(true);
    try {
      setId(await signaler(enfant.id, probleme));
    } catch {
      // Le bandeau d'erreur de l'application explique l'échec.
    } finally {
      setEnCours(false);
    }
  };

  return (
    <Fenetre titre={`${enfant.prenom} : problème à la garderie`} onFermer={onFermer}>
      {sig ? (
        <SuiviSignalement sig={sig} enfant={enfant} role="educatrice" />
      ) : etape === "danger" ? (
        <div className="space-y-4 p-4">
          <div>
            <p className="font-semibold">La vie de l&apos;enfant est-elle en danger ?</p>
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[0.92rem] text-fg-soft">
              <li>il ne respire plus, ou respire très mal ;</li>
              <li>il fait des convulsions ;</li>
              <li>il a perdu connaissance.</li>
            </ul>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Bouton variante="danger" taille="lg" icone={Siren} chargement={enCours} onClick={() => creer({ type: "autre", note: "Urgence vitale", dangerVital: true })}>
              Oui : secours d&apos;abord
            </Bouton>
            <Bouton variante="secondaire" taille="lg" disabled={enCours} onClick={() => setEtape("probleme")}>
              Non : prévenir les parents
            </Bouton>
          </div>
        </div>
      ) : (
        <form
          className="space-y-4 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (type) void creer({ type, note: note.trim() || undefined, dangerVital: false });
          }}
        >
          <fieldset>
            <legend className="mb-2 font-semibold">Quel est le problème ?</legend>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(LIBELLE_PROBLEME) as TypeProbleme[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={type === t}
                  onClick={() => setType(t)}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-md border px-3 py-2.5 text-left text-[0.9rem] transition-colors",
                    type === t ? "border-primary-600 bg-brand-soft font-medium text-brand-fg ring-1 ring-primary-600" : "border-line-strong hover:bg-card-muted",
                  )}
                >
                  {LIBELLE_PROBLEME[t]}
                  {type === t && <Check size={16} strokeWidth={3} className="shrink-0" aria-hidden />}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="block">
            <span className="mb-1 block text-[0.9rem] font-medium">Précisions (facultatif)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 500))}
              rows={2}
              placeholder="Par exemple : 39 °C à 10 h, a vomi deux fois"
              className="input w-full px-3 py-2"
            />
          </label>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            <Bouton variante="fantome" onClick={() => setEtape("danger")}>
              Retour
            </Bouton>
            <Bouton type="submit" icone={Phone} disabled={!type} chargement={enCours} className="w-full sm:w-auto">
              Enregistrer, puis prévenir les parents
            </Bouton>
          </div>
        </form>
      )}
    </Fenetre>
  );
}

/* ------------------------------------------------------ suivi de la chaîne */

function Etape({ fait, actif, titre, detail, children }: { fait: boolean; actif: boolean; titre: string; detail?: string; children?: React.ReactNode }) {
  return (
    <li className="relative flex gap-3 pb-4 last:pb-0">
      <span
        className={cn(
          "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border text-xs",
          fait ? "border-ok bg-ok text-white" : actif ? "border-primary-600 text-brand-fg" : "border-line-strong text-muted",
        )}
        aria-hidden
      >
        {fait ? <Check size={13} strokeWidth={3} /> : null}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn("text-[0.92rem] font-medium", !fait && !actif && "text-muted")}>{titre}</p>
        {detail && <p className="text-[0.85rem] text-muted">{detail}</p>}
        {actif && children && <div className="mt-2 flex flex-wrap gap-2">{children}</div>}
      </div>
    </li>
  );
}

export function SuiviSignalement({ sig, enfant, role }: { sig: Signalement; enfant?: Enfant; role: "educatrice" | "agent" }) {
  const suivre = useStore((s) => s.suivreSignalement);
  const [enCours, setEnCours] = useState<string | null>(null);
  const telephone = enfant?.mere.telephone || sig.telephoneParents || "";

  const agir = async (suite: SuiteSignalement) => {
    setEnCours(suite.action);
    try {
      await suivre(sig.id, suite);
    } catch {
      // Bandeau d'erreur de l'application.
    } finally {
      setEnCours(null);
    }
  };
  const charge = (a: string) => enCours === a;
  const occupe = enCours !== null;

  const clos = Boolean(sig.closLe);
  const secoursOk = !sig.dangerVital || Boolean(sig.secoursAppelesLe);
  const parentsOk = Boolean(sig.parentsPrevenusLe);
  const reponseOk = Boolean(sig.reponseParents);
  const agentOk = Boolean(sig.agentAlerteLe);
  const educ = role === "educatrice";

  // L'agent n'est alerté qu'après les parents, sauf urgence vitale (secours déjà appelés).
  const motifAgent: NonNullable<Signalement["motifAgent"]> | null = sig.dangerVital
    ? "urgence"
    : sig.reponseParents === "evacuation"
      ? "evacuation"
      : sig.reponseParents === "pas_de_reponse"
        ? "pas_de_reponse"
        : sig.reponseParents === "viennent"
          ? "persiste"
          : null;

  const appelerParents = telephone ? (
    <a
      href={tel(telephone)}
      onClick={() => !parentsOk && void agir({ action: "parents", canal: "appel" })}
      className="inline-flex h-10 items-center gap-2 rounded-md bg-primary-600 px-3.5 text-[0.92rem] font-medium text-white hover:bg-primary-700 dark:bg-primary-500"
    >
      <PhoneCall size={17} /> {parentsOk ? "Rappeler les parents" : "Appeler les parents"}
    </a>
  ) : (
    <span className="text-[0.88rem] text-danger">Aucun numéro de parent enregistré.</span>
  );

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Pastille ton={sig.dangerVital ? "danger" : "warn"} point>
          {sig.dangerVital ? "Urgence vitale" : LIBELLE_PROBLEME[sig.type]}
        </Pastille>
        <span className="text-[0.85rem] text-muted">
          Signalé à {heure(sig.creeLe)}
          {sig.garderie ? ` · ${sig.garderie}` : ""}
        </span>
        {clos && <Pastille ton="ok">Clos à {heure(sig.closLe!)}</Pastille>}
      </div>
      {sig.note && sig.note !== "Urgence vitale" && <p className="rounded-md bg-card-muted px-3 py-2 text-[0.9rem]">{sig.note}</p>}

      <ol className="pt-1">
        {sig.dangerVital && (
          <Etape
            fait={secoursOk}
            actif={educ && !clos && !secoursOk}
            titre="Appeler les secours"
            detail={sig.secoursAppelesLe ? `Secours prévenus à ${heure(sig.secoursAppelesLe)}` : NUMEROS_SECOURS.map((n) => `${n.libelle} : ${n.numero}`).join(" · ")}
          >
            {NUMEROS_SECOURS.map((n) => (
              <a key={n.numero} href={tel(n.numero)} className="inline-flex h-11 items-center gap-2 rounded-md bg-red-700 px-4 text-[0.95rem] font-semibold text-white hover:bg-red-800">
                <Siren size={18} /> {n.numero} <span className="font-normal opacity-90">{n.libelle.toLowerCase()}</span>
              </a>
            ))}
            <Bouton variante="secondaire" icone={Check} chargement={charge("secours")} disabled={occupe} onClick={() => void agir({ action: "secours" })}>
              Les secours sont prévenus
            </Bouton>
          </Etape>
        )}

        <Etape
          fait={parentsOk}
          actif={educ && !clos && secoursOk && !parentsOk}
          titre={sig.dangerVital ? "Prévenir les parents" : "Prévenir les parents d'abord"}
          detail={
            sig.parentsPrevenusLe
              ? `${sig.canalParents === "vocal" ? "Vocal envoyé" : "Appelés"} à ${heure(sig.parentsPrevenusLe)}${telephone ? ` · ${telephone}` : ""}`
              : telephone || undefined
          }
        >
          {appelerParents}
          <Bouton variante="secondaire" icone={Mic} disabled title="Arrive avec l'enregistrement des vocaux">
            Envoyer un vocal (bientôt)
          </Bouton>
        </Etape>

        <Etape
          fait={reponseOk}
          actif={educ && !clos && parentsOk && !reponseOk}
          titre="Réponse des parents"
          detail={sig.reponseParents ? `${LIBELLE_REPONSE[sig.reponseParents]}${sig.reponseLe ? ` (${heure(sig.reponseLe)})` : ""}` : undefined}
        >
          {(Object.keys(LIBELLE_REPONSE) as NonNullable<Signalement["reponseParents"]>[]).map((r) => (
            <Bouton
              key={r}
              variante="secondaire"
              taille="sm"
              disabled={occupe}
              onClick={() => void agir({ action: "reponse", reponse: r })}
              className="h-auto min-h-8 whitespace-normal py-1.5 text-left"
            >
              {LIBELLE_REPONSE[r]}
            </Bouton>
          ))}
        </Etape>

        <Etape
          fait={agentOk}
          actif={educ && !clos && !agentOk && motifAgent !== null && (sig.dangerVital ? secoursOk : reponseOk)}
          titre="Alerter l'agent de santé"
          detail={
            sig.agentAlerteLe
              ? `Agent alerté à ${heure(sig.agentAlerteLe)}${sig.motifAgent ? ` : ${LIBELLE_MOTIF[sig.motifAgent]}` : ""}`
              : sig.reponseParents === "viennent"
                ? "Seulement si le problème continue."
                : "Seulement si les parents ne répondent pas ou acceptent le centre de santé."
          }
        >
          {motifAgent && (
            <Bouton
              variante={motifAgent === "persiste" ? "secondaire" : "primaire"}
              icone={Stethoscope}
              chargement={charge("alerter_agent")}
              disabled={occupe}
              onClick={() => void agir({ action: "alerter_agent", motif: motifAgent })}
            >
              {motifAgent === "persiste" ? "Le problème continue : alerter l'agent" : "Alerter l'agent de santé"}
            </Bouton>
          )}
          {sig.reponseParents === "pas_de_reponse" && appelerParents}
        </Etape>
      </ol>

      {!clos && (educ ? reponseOk || agentOk : agentOk) && (
        <div className="flex justify-end border-t border-line pt-3">
          <Bouton variante="secondaire" icone={CheckCircle2} chargement={charge("clore")} disabled={occupe} onClick={() => void agir({ action: "clore" })}>
            {educ ? "Clore : l'enfant est pris en charge" : "Clore : pris en charge"}
          </Bouton>
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------- listes (garderie, agent) */

/** Accueil de la garderie : les problèmes signalés aujourd'hui et encore ouverts. */
export function SignalementsGarderie({ enfants }: { enfants: Enfant[] }) {
  const ouverts = useSignalementsOuverts();
  const [ouvert, setOuvert] = useState<Signalement | null>(null);
  const enfantDe = (s: Signalement) => enfants.find((e) => e.id === s.enfantId);
  if (!ouverts.length) return null;
  return (
    <Carte className="border-warn/40">
      <CarteEntete titre={`Problèmes signalés (${ouverts.length})`} description="Parents d'abord, agent de santé ensuite" icone={AlertTriangle} />
      <ul className="divide-y divide-line">
        {ouverts.map((s) => {
          const e = enfantDe(s);
          return (
            <li key={s.id}>
              <button onClick={() => setOuvert(s)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-card-muted">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{e?.prenom ?? s.prenomEnfant ?? "Enfant"}</span>
                  <span className="block truncate text-xs text-muted">
                    {s.dangerVital ? "Urgence vitale" : LIBELLE_PROBLEME[s.type]} · {etatCourt(s)}
                  </span>
                </span>
                <Pastille ton={s.dangerVital ? "danger" : "warn"} taille="sm">
                  {heure(s.creeLe)}
                </Pastille>
              </button>
            </li>
          );
        })}
      </ul>
      {ouvert && enfantDe(ouvert) && <FenetreSignalement enfant={enfantDe(ouvert)!} signalementId={ouvert.id} onFermer={() => setOuvert(null)} />}
    </Carte>
  );
}

/** Où en est la chaîne, en quelques mots. */
export function etatCourt(s: Signalement): string {
  if (s.closLe) return "clos";
  if (s.agentAlerteLe) return "agent alerté";
  if (s.reponseParents) return LIBELLE_REPONSE[s.reponseParents].toLowerCase();
  if (s.parentsPrevenusLe) return "parents prévenus, réponse attendue";
  if (s.dangerVital && !s.secoursAppelesLe) return "secours à appeler";
  return "parents à prévenir";
}

/** Tableau de bord de l'agent : les signalements transmis à son centre et encore ouverts. */
export function SignalementsPourAgent() {
  const ouverts = useSignalementsOuverts();
  const enfants = useStore((s) => s.enfants);
  const [ouvertId, setOuvertId] = useState<string | null>(null);
  // Lu dans le store à chaque rendu : la fenêtre montre l'état à jour après une action.
  const ouvert = useStore((s) => s.signalements.find((x) => x.id === ouvertId)) ?? null;
  if (!ouverts.length && !ouvert) return null;
  return (
    <Carte className="border-danger/40">
      <CarteEntete titre={`Signalements des garderies (${ouverts.length})`} description="Transmis par l'éducatrice de la garderie" icone={BellRing} />
      <ul className="divide-y divide-line">
        {ouverts.map((s) => {
          const e = enfants.find((x) => x.id === s.enfantId);
          const numero = s.telephoneParents || e?.mere.telephone;
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {e ? (
                    <Link href={`/enfant/${e.id}`} className="hover:underline">
                      {e.prenom}
                    </Link>
                  ) : (
                    (s.prenomEnfant ?? "Enfant")
                  )}
                  {s.garderie ? <span className="font-normal text-muted"> · {s.garderie}</span> : null}
                </span>
                <span className="block text-xs text-muted">
                  {s.dangerVital ? "Urgence vitale" : LIBELLE_PROBLEME[s.type]}
                  {s.motifAgent ? ` · ${LIBELLE_MOTIF[s.motifAgent]}` : ""}
                  {s.agentAlerteLe ? ` · ${heure(s.agentAlerteLe)}` : ""}
                </span>
              </span>
              {numero && (
                <a href={tel(numero)} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-strong px-2.5 text-[0.85rem] font-medium hover:bg-card-muted">
                  <Phone size={15} /> Parents
                </a>
              )}
              <Bouton taille="sm" variante="secondaire" onClick={() => setOuvertId(s.id)}>
                Détails
              </Bouton>
            </li>
          );
        })}
      </ul>
      {ouvert && (
        <Fenetre titre={`${ouvert.prenomEnfant ?? "Enfant"} : signalement de la garderie`} onFermer={() => setOuvertId(null)}>
          <SuiviSignalement sig={ouvert} role="agent" />
        </Fenetre>
      )}
    </Carte>
  );
}

