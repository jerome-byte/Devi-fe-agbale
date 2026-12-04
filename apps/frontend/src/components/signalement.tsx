"use client";

// Problème d'un enfant à la garderie.
//
// Règle validée par le référent médical, Gerson Akagbe (docs/Validation_Gerson_garderie.docx,
// 2 décembre), jamais l'agent de santé :
// - urgence vitale (il ne respire plus ou respire très mal, convulsions, perte de connaissance) :
//   l'éducatrice appelle d'abord les secours (118, 8200), puis les parents, en partant vers le
//   centre de santé le plus proche ; l'UNICEF (espace de pilotage) est alerté automatiquement ;
// - tout autre problème : les parents d'abord. S'il devient une urgence vitale, le bouton
//   « C'est devenu une urgence vitale » passe aux secours.

import { AlertTriangle, BellRing, Check, CheckCircle2, Mic, PhoneCall, Siren } from "lucide-react";
import { useMemo, useState } from "react";
import { estErreurReseau } from "@/lib/base";
import { heure } from "@/lib/dates";
import { useStore, type SuiteSignalement } from "@/lib/store";
import type { Enfant, Signalement, TypeProbleme } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Bouton, Carte, CarteEntete, Fenetre, Pastille } from "./ui";

/** Numéros de secours confirmés (Gerson, 2 décembre). */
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
  secours: "Les parents sont d'accord pour appeler les secours",
  evacuation: "Les parents sont d'accord pour le centre de santé",
  pas_de_reponse: "Les parents ne répondent pas",
};

/** Réponses des parents proposées à l'écran (« secours » reste lisible pour les anciens signalements). */
const REPONSES_PROPOSEES: NonNullable<Signalement["reponseParents"]>[] = ["viennent", "evacuation", "pas_de_reponse"];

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
  const [type, setType] = useState<TypeProbleme | null>(null);
  const [note, setNote] = useState("");
  const [enCours, setEnCours] = useState(false);
  // Sans réseau, le signalement ne peut pas être enregistré : on donne quand même les numéros.
  const [sansReseau, setSansReseau] = useState(false);
  const [vital, setVital] = useState(false);

  const creer = async (probleme: { type: TypeProbleme; note?: string; dangerVital: boolean }) => {
    setEnCours(true);
    setVital(probleme.dangerVital);
    try {
      setId(await signaler(enfant.id, probleme));
    } catch (e) {
      // Erreur de la base : le bandeau de l'application l'explique.
      if (estErreurReseau(e)) setSansReseau(true);
    } finally {
      setEnCours(false);
    }
  };

  const boutonsSecours = NUMEROS_SECOURS.map((n) => (
    <a key={n.numero} href={tel(n.numero)} className="inline-flex h-11 items-center gap-2 rounded-md bg-red-700 px-4 text-[0.95rem] font-semibold text-white hover:bg-red-800">
      <Siren size={18} /> {n.numero} <span className="font-normal opacity-90">{n.libelle.toLowerCase()}</span>
    </a>
  ));
  const boutonParents = enfant.mere.telephone ? (
    <a href={tel(enfant.mere.telephone)} className="inline-flex h-11 items-center gap-2 rounded-md bg-primary-600 px-4 text-[0.95rem] font-medium text-white hover:bg-primary-700">
      <PhoneCall size={17} /> Appeler les parents ({enfant.mere.telephone})
    </a>
  ) : null;

  return (
    <Fenetre titre={`${enfant.prenom} : problème à la garderie`} onFermer={onFermer}>
      {sig ? (
        <SuiviSignalement sig={sig} enfant={enfant} />
      ) : sansReseau ? (
        <div className="space-y-3 p-4">
          <p className="rounded-md bg-warn-soft px-3 py-2 text-[0.9rem] text-warn">
            Pas de réseau : le signalement n&apos;est pas enregistré.{" "}
            {vital
              ? "Appelez d'abord les secours, puis les parents, et partez vers le centre de santé le plus proche."
              : "Appelez directement les parents ; en cas d'urgence vitale, les secours d'abord."}{" "}
            Signalez-le à nouveau quand le réseau revient.
          </p>
          <div className="flex flex-wrap gap-2">
            {vital ? (
              <>
                {boutonsSecours}
                {boutonParents}
              </>
            ) : (
              <>
                {boutonParents}
                {boutonsSecours}
              </>
            )}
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
          <div className="rounded-md border border-danger/40 bg-danger-soft p-3">
            <p className="font-semibold text-danger">Urgence vitale ?</p>
            <p className="mt-0.5 text-[0.88rem] text-fg-soft">
              S&apos;il ne respire plus ou respire très mal, s&apos;il fait des convulsions ou s&apos;il a perdu connaissance : appelez d&apos;abord les
              secours, puis les parents.
            </p>
            <Bouton
              type="button"
              variante="danger"
              icone={Siren}
              chargement={enCours && vital}
              disabled={enCours}
              onClick={() => void creer({ type: type ?? "autre", note: note.trim() || "Urgence vitale", dangerVital: true })}
              className="mt-2 w-full sm:w-auto"
            >
              Urgence vitale : appeler les secours
            </Bouton>
          </div>
          <fieldset>
            <legend className="mb-2 font-semibold">Sinon, quel est le problème ?</legend>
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
          <div className="flex justify-end">
            <Bouton type="submit" icone={PhoneCall} disabled={!type || enCours} chargement={enCours && !vital} className="w-full sm:w-auto">
              Enregistrer, puis appeler les parents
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

export function SuiviSignalement({ sig, enfant }: { sig: Signalement; enfant?: Enfant }) {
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
  const secoursOk = Boolean(sig.secoursAppelesLe);
  const parentsOk = Boolean(sig.parentsPrevenusLe);
  const reponseOk = Boolean(sig.reponseParents);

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

  const etapeSecours = (
    <Etape
      fait={secoursOk}
      actif={!clos && !secoursOk}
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
  );

  const etapeParents = (
    <Etape
      fait={parentsOk}
      // Urgence vitale : les parents juste après les secours (on peut aussi les appeler en attendant).
      actif={!clos && !parentsOk && (!sig.dangerVital || secoursOk)}
      titre="Appeler les parents"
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
      {sig.unicefAlerteLe && (
        <p className="flex items-center gap-2 rounded-md bg-danger-soft px-3 py-2 text-[0.88rem] text-danger">
          <BellRing size={16} className="shrink-0" /> UNICEF alerté à {heure(sig.unicefAlerteLe)}
          {sig.unicefVuLe ? `, pris en charge à ${heure(sig.unicefVuLe)}` : ""}.
        </p>
      )}

      <ol className="pt-1">
        {sig.dangerVital ? (
          // Urgence vitale (Gerson) : les secours d'abord, puis les parents, en route vers le centre de santé.
          <>
            {etapeSecours}
            {etapeParents}
            <Etape
              fait={false}
              actif={!clos && secoursOk}
              titre="Partir vers le centre de santé le plus proche"
              detail={enfant?.centreNom ? `Centre de suivi de l'enfant : ${enfant.centreNom}` : "Avec l'enfant, en attendant ou avec les secours."}
            />
          </>
        ) : (
          <>
            {etapeParents}
            <Etape
              fait={reponseOk && sig.reponseParents !== "pas_de_reponse"}
              actif={!clos && parentsOk && (!reponseOk || sig.reponseParents === "pas_de_reponse")}
              titre="Réponse des parents"
              detail={sig.reponseParents ? `${LIBELLE_REPONSE[sig.reponseParents]}${sig.reponseLe ? ` (${heure(sig.reponseLe)})` : ""}` : undefined}
            >
              {REPONSES_PROPOSEES.filter((r) => r !== sig.reponseParents).map((r) => (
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
              {sig.reponseParents === "pas_de_reponse" && appelerParents}
            </Etape>
          </>
        )}
      </ol>

      {!clos && (
        <div className="flex flex-wrap justify-between gap-2 border-t border-line pt-3">
          {!sig.dangerVital ? (
            // Un signe d'urgence vitale apparaît : les secours tout de suite (l'UNICEF est alerté).
            <Bouton variante="fantome" icone={Siren} chargement={charge("grave")} disabled={occupe} onClick={() => void agir({ action: "grave" })} className="text-danger">
              C&apos;est devenu une urgence vitale
            </Bouton>
          ) : (
            <span />
          )}
          {((reponseOk && !sig.dangerVital) || (secoursOk && sig.dangerVital)) && (
            <Bouton variante="secondaire" icone={CheckCircle2} chargement={charge("clore")} disabled={occupe} onClick={() => void agir({ action: "clore" })}>
              Clore : l&apos;enfant est pris en charge
            </Bouton>
          )}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------- liste (garderie) */

/** Accueil de la garderie : les problèmes signalés aujourd'hui et encore ouverts. */
export function SignalementsGarderie({ enfants }: { enfants: Enfant[] }) {
  const ouverts = useSignalementsOuverts();
  const [ouvert, setOuvert] = useState<Signalement | null>(null);
  const enfantDe = (s: Signalement) => enfants.find((e) => e.id === s.enfantId);
  if (!ouverts.length) return null;
  return (
    <Carte className="border-warn/40">
      <CarteEntete titre={`Problèmes signalés (${ouverts.length})`} description="Urgence vitale : les secours d'abord ; sinon, les parents d'abord" icone={AlertTriangle} />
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
  if (s.dangerVital) {
    if (!s.secoursAppelesLe) return "secours à appeler";
    if (!s.parentsPrevenusLe) return "secours prévenus, parents à appeler";
    return "en route vers le centre de santé";
  }
  if (s.reponseParents) return LIBELLE_REPONSE[s.reponseParents].toLowerCase();
  if (s.parentsPrevenusLe) return "parents prévenus, réponse attendue";
  return "parents à prévenir";
}
