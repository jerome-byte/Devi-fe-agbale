"use client";

import { ArrowLeft, Eye, EyeOff, KeyRound, MailCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

/**
 * « Mot de passe oublié ? » (sql/39_mot_de_passe_oublie.sql, /api/mot-de-passe-oublie).
 * 1. adresse e-mail : un code à 6 chiffres part si un compte existe ;
 * 2. code et nouveau mot de passe : le mot de passe est changé, la personne se reconnecte
 *    (la double authentification reste demandée).
 */
export function MotDePasseOublie({ emailInitial, onRetour }: { emailInitial: string; onRetour: (fait: { email: string } | null) => void }) {
  const [email, setEmail] = useState(emailInitial);
  const [etape, setEtape] = useState<"email" | "code">("email");
  const [code, setCode] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [attente, setAttente] = useState(0);

  // Un code par minute au plus : le bouton « Renvoyer » attend.
  useEffect(() => {
    if (attente <= 0) return;
    const t = setTimeout(() => setAttente((a) => a - 1), 1000);
    return () => clearTimeout(t);
  }, [attente]);

  const appeler = async (corps: Record<string, string>) => {
    const r = await fetch("/api/mot-de-passe-oublie", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corps),
    }).catch(() => null);
    if (!r) throw new Error("Pas de connexion : réessayez quand le réseau revient.");
    const d = (await r.json().catch(() => ({}))) as { detail?: string; message?: string; expire_minutes?: number };
    if (!r.ok) throw new Error(d.detail ?? "La demande a échoué.");
    return d;
  };

  const demander = async (e?: FormEvent) => {
    e?.preventDefault();
    setErreur(null);
    setEnvoi(true);
    try {
      const d = await appeler({ action: "envoyer", email });
      setInfo(`${d.message ?? "Si un compte existe avec cette adresse, un code vient d'y être envoyé."} Il est valable ${d.expire_minutes ?? 15} minutes. Pensez à regarder dans les courriers indésirables.`);
      setEtape("code");
      setAttente(60);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : String(err));
    } finally {
      setEnvoi(false);
    }
  };

  const changer = async (e: FormEvent) => {
    e.preventDefault();
    setErreur(null);
    if (motDePasse !== confirmation) {
      setErreur("Les deux mots de passe ne sont pas identiques.");
      return;
    }
    setEnvoi(true);
    try {
      await appeler({ action: "changer", email, code, motDePasse });
      onRetour({ email: email.trim().toLowerCase() });
    } catch (err) {
      setErreur(err instanceof Error ? err.message : String(err));
      setEnvoi(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => onRetour(null)} className="mb-5 inline-flex w-fit items-center gap-1.5 text-[0.88rem] text-muted hover:text-fg">
        <ArrowLeft size={15} /> Retour à la connexion
      </button>
      <h1 className="text-2xl font-semibold">Mot de passe oublié</h1>

      {etape === "email" ? (
        <>
          <p className="mt-1 text-muted">Entrez l&apos;adresse e-mail de votre compte. Vous recevrez un code à 6 chiffres pour choisir un nouveau mot de passe.</p>
          <form onSubmit={demander} className="mt-5 space-y-4">
            <label className="block">
              <span className="label">Adresse e-mail</span>
              <input type="email" required autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
            </label>
            {erreur && <p className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-[0.88rem] text-danger">{erreur}</p>}
            <button type="submit" disabled={envoi} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-primary-600 font-semibold text-white transition hover:bg-primary-700 disabled:opacity-60">
              <MailCheck size={17} /> {envoi ? "Envoi…" : "Recevoir un code"}
            </button>
          </form>
        </>
      ) : (
        <>
          {info && <p className="mt-2 rounded-md border border-line bg-card-muted px-3 py-2 text-[0.88rem] text-fg-soft">{info}</p>}
          <form onSubmit={changer} className="mt-5 space-y-4">
            <label className="block">
              <span className="label">Code reçu par e-mail</span>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                autoFocus
                pattern="\d{6}"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="input tracking-[0.3em]"
                placeholder="000000"
              />
            </label>
            <label className="block">
              <span className="label">Nouveau mot de passe</span>
              <span className="relative block">
                <input
                  type={visible ? "text" : "password"}
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={motDePasse}
                  onChange={(e) => setMotDePasse(e.target.value)}
                  className="input pr-11"
                />
                <button
                  type="button"
                  onClick={() => setVisible((v) => !v)}
                  className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-card-muted hover:text-fg"
                  aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                  title={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                >
                  {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </span>
              <span className="mt-1 block text-[0.82rem] text-muted">10 caractères au moins, avec des lettres et des chiffres.</span>
            </label>
            <label className="block">
              <span className="label">Confirmer le nouveau mot de passe</span>
              <input
                type={visible ? "text" : "password"}
                required
                minLength={10}
                autoComplete="new-password"
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                className="input"
              />
            </label>
            {erreur && <p className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-[0.88rem] text-danger">{erreur}</p>}
            <button
              type="submit"
              disabled={envoi || code.length !== 6}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-primary-600 font-semibold text-white transition hover:bg-primary-700 disabled:opacity-60"
            >
              <KeyRound size={17} /> {envoi ? "Enregistrement…" : "Changer le mot de passe"}
            </button>
          </form>
          <p className="mt-4 text-[0.85rem] text-muted">
            Pas de code ?{" "}
            {attente > 0 ? (
              <span>Nouveau code possible dans {attente} s.</span>
            ) : (
              <button type="button" disabled={envoi} onClick={() => void demander()} className="font-medium text-brand-fg underline-offset-2 hover:underline">
                Renvoyer un code
              </button>
            )}{" "}
            ·{" "}
            <button
              type="button"
              onClick={() => {
                setEtape("email");
                setErreur(null);
                setCode("");
              }}
              className="font-medium text-brand-fg underline-offset-2 hover:underline"
            >
              Changer d&apos;adresse
            </button>
          </p>
        </>
      )}
    </>
  );
}
