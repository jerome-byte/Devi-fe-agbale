"use client";

// Questionnaire de dépistage aux âges clés (lib/depistage.ts), validé par Gerson le 2 décembre.
// Une question à la fois serait plus lente sur le terrain : toutes les questions sont sur
// une page, avec deux gros boutons Oui / Non chacune, et le résultat suggéré en bas.

import { Check, PhoneCall } from "lucide-react";
import { useMemo, useState } from "react";
import { LIBELLE_DOMAINE, LIBELLE_RESULTAT, QUESTIONNAIRES, resultatSuggere, type ResultatDepistage } from "@/lib/depistage";
import { useStore } from "@/lib/store";
import type { Enfant } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Bouton, Fenetre, Pastille, type Ton } from "./ui";

export const TON_RESULTAT: Record<ResultatDepistage, Ton> = { ok: "ok", a_surveiller: "warn", a_orienter: "danger" };

const EXPLICATION: Record<ResultatDepistage, string> = {
  ok: "Les réponses correspondent à ce qu'on attend à cet âge.",
  a_surveiller: "Une réponse est inattendue : on repose les questions dans un mois. Rien n'est envoyé aux parents.",
  a_orienter: "Proposez aux parents d'aller consulter, ou orientez-les vers un pédiatre pour un suivi. Ce n'est jamais un diagnostic.",
};

export function FenetreQuestionnaire({ enfant, age, onFermer }: { enfant: Enfant; age: number; onFermer: () => void }) {
  const depister = useStore((s) => s.depister);
  const questions = useMemo(() => QUESTIONNAIRES[age] ?? [], [age]);
  const [reponses, setReponses] = useState<Record<string, boolean>>({});
  const [choix, setChoix] = useState<ResultatDepistage | null>(null);
  const complet = questions.every((q) => q.id in reponses);
  const { resultat, inattendues } = useMemo(() => resultatSuggere(questions, reponses), [questions, reponses]);
  const final = choix ?? resultat;

  return (
    <Fenetre titre={`${enfant.prenom} : questionnaire des ${age} mois`} onFermer={onFermer}>
      <div className="space-y-4 p-4">
        <p className="rounded-md bg-card-muted px-3 py-2 text-[0.85rem] text-fg-soft">
          Questions validées par le référent médical de l&apos;équipe. Le résultat n&apos;est jamais un diagnostic.
        </p>
        <p className="text-[0.9rem] text-fg-soft">Posez les questions à la personne qui s&apos;occupe de l&apos;enfant, ou observez-le.</p>

        <ol className="space-y-3">
          {questions.map((q, i) => {
            const r = reponses[q.id];
            return (
              <li key={q.id} className="rounded-md border border-line p-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">{LIBELLE_DOMAINE[q.domaine]}</p>
                <p className="mt-0.5 text-[0.95rem]">
                  {i + 1}. {q.texte}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label={q.texte}>
                  {[true, false].map((v) => (
                    <button
                      key={String(v)}
                      type="button"
                      role="radio"
                      aria-checked={r === v}
                      onClick={() => {
                        setReponses((x) => ({ ...x, [q.id]: v }));
                        setChoix(null);
                      }}
                      className={cn(
                        "flex h-10 items-center justify-center gap-1.5 rounded-md border text-[0.92rem] font-medium transition-colors",
                        r === v
                          ? v === q.attendu
                            ? "border-ok bg-ok-soft text-ok"
                            : "border-warn bg-warn-soft text-warn"
                          : "border-line-strong hover:bg-card-muted",
                      )}
                    >
                      {r === v && <Check size={15} strokeWidth={3} aria-hidden />}
                      {v ? "Oui" : "Non"}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>

        <div className="space-y-2 border-t border-line pt-3">
          <p className="text-[0.9rem] font-medium">
            Résultat {complet ? "suggéré" : "(répondez à toutes les questions)"}
          </p>
          {complet && (
            <>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(LIBELLE_RESULTAT) as ResultatDepistage[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={final === r}
                    onClick={() => setChoix(r)}
                    className={cn("rounded-md border px-2.5 py-1.5 text-[0.88rem]", final === r ? "border-primary-600 bg-brand-soft font-medium text-brand-fg" : "border-line-strong")}
                  >
                    {LIBELLE_RESULTAT[r]}
                    {r === resultat && <span className="text-muted"> (suggéré)</span>}
                  </button>
                ))}
              </div>
              <p className="text-[0.85rem] text-muted">
                {EXPLICATION[final]}
                {inattendues.length > 0 && ` Réponses à noter : ${inattendues.map((q) => LIBELLE_DOMAINE[q.domaine].toLowerCase()).join(", ")}.`}
              </p>
              {final === "a_orienter" && enfant.mere.telephone && (
                <a
                  href={`tel:${enfant.mere.telephone.replace(/[^\d+]/g, "")}`}
                  className="inline-flex h-10 items-center gap-2 rounded-md bg-primary-600 px-3.5 text-[0.92rem] font-medium text-white hover:bg-primary-700 dark:bg-primary-500"
                >
                  <PhoneCall size={17} /> Appeler les parents ({enfant.mere.telephone})
                </a>
              )}
            </>
          )}
          <div className="flex justify-end">
            <Bouton
              disabled={!complet}
              onClick={() => {
                depister(enfant.id, age, final, reponses);
                onFermer();
              }}
              className="w-full sm:w-auto"
            >
              Enregistrer : {LIBELLE_RESULTAT[final]}
            </Bouton>
          </div>
        </div>
      </div>
    </Fenetre>
  );
}

export function PastilleDepistage({ r }: { r: ResultatDepistage }) {
  return (
    <Pastille ton={TON_RESULTAT[r]} point>
      {r === "a_orienter" ? "À orienter : consultation proposée" : LIBELLE_RESULTAT[r]}
    </Pastille>
  );
}
