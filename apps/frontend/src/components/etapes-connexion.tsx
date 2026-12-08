"use client";

import { Eye, EyeOff, KeyRound, Loader2, ShieldCheck, Smartphone } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState, type FormEvent } from "react";
import { changerMotDePasse, commencerEnrolement, envoyerCodeEmail, verifierCode, verifierCodeEmail, type EtapesConnexion } from "@/lib/base";

function Erreur({ texte }: { texte: string | null }) {
  if (!texte) return null;
  return <p className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-[0.88rem] text-danger">{texte}</p>;
}

function Valider({ envoi, children }: { envoi: boolean; children: React.ReactNode }) {
  return (
    <button type="submit" disabled={envoi} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-primary-600 font-semibold text-white transition hover:bg-primary-700 disabled:opacity-60">
      {envoi ? <Loader2 size={17} className="animate-spin" /> : null} {children}
    </button>
  );
}

function ChampCode({ valeur, onChange }: { valeur: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="label">Code à 6 chiffres</span>
      <input
        required
        autoFocus
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={6}
        value={valeur}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
        className="input tnum text-center text-xl tracking-[0.5em]"
      />
    </label>
  );
}

/** Action d'une étape : erreur affichée, bouton bloqué pendant l'envoi. */
function useEnvoi() {
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const lancer = async (action: () => Promise<void>) => {
    setEnvoi(true);
    setErreur(null);
    try {
      await action();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    } finally {
      setEnvoi(false);
    }
  };
  return { envoi, erreur, lancer };
}

/**
 * Compte qui a déjà une application d'authentification : code de l'application, ou code par e-mail.
 * Le code e-mail n'est pas proposé tant que le mot de passe provisoire n'est pas changé : Supabase
 * exige alors le niveau aal2 (application) pour changer le mot de passe.
 */
function EtapeCode({ facteurId, emailPossible, onFait }: { facteurId: string; emailPossible: boolean; onFait: () => Promise<void> }) {
  const [code, setCode] = useState("");
  const [parEmail, setParEmail] = useState(false);
  const [emailEnvoye, setEmailEnvoye] = useState(false);
  const { envoi, erreur, lancer } = useEnvoi();
  const envoyer = () =>
    void lancer(async () => {
      await envoyerCodeEmail();
      setParEmail(true);
      setEmailEnvoye(true);
    });
  const valider = (e: FormEvent) => {
    e.preventDefault();
    void lancer(async () => {
      if (parEmail) await verifierCodeEmail(code);
      else await verifierCode(facteurId, code);
      await onFait();
    });
  };
  return (
    <form onSubmit={valider} className="space-y-4">
      <h1 className="flex items-center gap-2 text-2xl font-semibold">
        <Smartphone size={22} /> Code de vérification
      </h1>
      {parEmail ? (
        <p className="rounded-md bg-brand-soft px-3 py-2 text-[0.88rem] text-brand-fg">
          {emailEnvoye
            ? "Un code à 6 chiffres a été envoyé à l'adresse e-mail de votre compte. Il est valable 10 minutes."
            : "Envoi du code…"}
          <button type="button" onClick={envoyer} disabled={envoi} className="ml-2 font-semibold underline disabled:opacity-50">
            Renvoyer
          </button>
        </p>
      ) : (
        <>
          <p className="text-muted">Ouvrez votre application d&apos;authentification et entrez le code affiché pour ɖevi ƒe agbalẽ.</p>
          {emailPossible && (
            <button type="button" onClick={envoyer} disabled={envoi} className="text-[0.9rem] font-medium text-brand-fg hover:underline disabled:opacity-50">
              Je préfère recevoir un code par e-mail
            </button>
          )}
        </>
      )}
      <ChampCode valeur={code} onChange={setCode} />
      <Erreur texte={erreur} />
      <Valider envoi={envoi}>Vérifier</Valider>
    </form>
  );
}

function EtapeMotDePasse({ onFait }: { onFait: () => Promise<void> }) {
  const [motDePasse, setMotDePasse] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState(false);
  const { envoi, erreur, lancer } = useEnvoi();
  const regles = [
    { ok: motDePasse.length >= 10, texte: "10 caractères au moins" },
    { ok: /[a-zA-Z]/.test(motDePasse) && /\d/.test(motDePasse), texte: "des lettres et des chiffres" },
    { ok: !!motDePasse && motDePasse === confirmation, texte: "les deux saisies sont identiques" },
  ];
  const valider = (e: FormEvent) => {
    e.preventDefault();
    if (!regles.every((r) => r.ok)) return;
    void lancer(async () => {
      await changerMotDePasse(motDePasse);
      await onFait();
    });
  };
  return (
    <form onSubmit={valider} className="space-y-4">
      <h1 className="flex items-center gap-2 text-2xl font-semibold">
        <KeyRound size={22} /> Votre mot de passe
      </h1>
      <p className="text-muted">Première connexion : remplacez le mot de passe provisoire reçu par e-mail par un mot de passe que vous seul connaissez.</p>
      <label className="block">
        <span className="label">Nouveau mot de passe</span>
        <span className="relative block">
          <input type={visible ? "text" : "password"} required autoFocus autoComplete="new-password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} className="input pr-11" />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-card-muted hover:text-fg"
            aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
          >
            {visible ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </span>
      </label>
      <label className="block">
        <span className="label">Confirmer le mot de passe</span>
        <input type={visible ? "text" : "password"} required autoComplete="new-password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} className="input" />
      </label>
      <ul className="space-y-1 text-[0.85rem]">
        {regles.map((r) => (
          <li key={r.texte} className={r.ok ? "text-ok" : "text-muted"}>
            {r.ok ? "✓" : "·"} {r.texte}
          </li>
        ))}
      </ul>
      <Erreur texte={erreur} />
      <Valider envoi={envoi}>Enregistrer mon mot de passe</Valider>
    </form>
  );
}

function EtapeEnrolement({ onFait }: { onFait: () => Promise<void> }) {
  const [facteur, setFacteur] = useState<{ facteurId: string; uri: string; cle: string } | null>(null);
  const [code, setCode] = useState("");
  const [parEmail, setParEmail] = useState(false);
  const [emailEnvoye, setEmailEnvoye] = useState(false);
  const { envoi, erreur, lancer } = useEnvoi();
  const [erreurDepart, setErreurDepart] = useState<string | null>(null);

  useEffect(() => {
    let actif = true;
    commencerEnrolement()
      .then((f) => actif && setFacteur(f))
      .catch((e: Error) => actif && setErreurDepart(e.message));
    return () => {
      actif = false;
    };
  }, []);

  const envoyer = () =>
    void lancer(async () => {
      await envoyerCodeEmail();
      setParEmail(true);
      setEmailEnvoye(true);
    });

  const valider = (e: FormEvent) => {
    e.preventDefault();
    if (!parEmail && !facteur) return;
    void lancer(async () => {
      if (parEmail) await verifierCodeEmail(code);
      else await verifierCode(facteur!.facteurId, code);
      await onFait();
    });
  };

  return (
    <form onSubmit={valider} className="space-y-4">
      <h1 className="flex items-center gap-2 text-2xl font-semibold">
        <ShieldCheck size={22} /> Double authentification
      </h1>
      <p className="text-muted">
        Obligatoire pour ce compte. Choisissez une application d&apos;authentification (Google Authenticator, Microsoft Authenticator…){" "}
        <strong>ou</strong> recevez un code à 6 chiffres par e-mail. Le code sera demandé à chaque connexion.
      </p>

      {!parEmail && (
        <>
          {facteur ? (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-line p-4">
              <QRCodeSVG value={facteur.uri} size={168} />
              <p className="text-center text-[0.82rem] text-muted">
                Sans appareil photo, saisissez cette clé dans l&apos;application :
                <code className="mt-1 block break-all font-mono text-[0.85rem] text-fg">{facteur.cle.match(/.{1,4}/g)?.join(" ")}</code>
              </p>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-muted">
              {erreurDepart ? null : <Loader2 size={16} className="animate-spin" />} {erreurDepart ?? "Préparation…"}
            </p>
          )}
          <button type="button" onClick={envoyer} disabled={envoi} className="text-[0.9rem] font-medium text-brand-fg hover:underline disabled:opacity-50">
            Je préfère recevoir un code par e-mail
          </button>
        </>
      )}

      {parEmail && (
        <p className="rounded-md bg-brand-soft px-3 py-2 text-[0.88rem] text-brand-fg">
          {emailEnvoye
            ? "Un code à 6 chiffres a été envoyé à l'adresse e-mail de votre compte. Il est valable 10 minutes."
            : "Envoi du code…"}
          <button type="button" onClick={envoyer} disabled={envoi} className="ml-2 font-semibold underline disabled:opacity-50">
            Renvoyer
          </button>
        </p>
      )}

      <ChampCode valeur={code} onChange={setCode} />
      <Erreur texte={erreur} />
      <Valider envoi={envoi || (!parEmail && !facteur)}>{parEmail ? "Vérifier" : "Activer"}</Valider>
    </form>
  );
}

/** Étape suivante de la connexion, dans l'ordre : code, mot de passe, double authentification. */
export function EtapesSecurite({ etapes, onSuivant, onAnnuler }: { etapes: EtapesConnexion; onSuivant: () => Promise<void>; onAnnuler: () => void }) {
  return (
    <>
      {etapes.code ? (
        <EtapeCode facteurId={etapes.code} emailPossible={!etapes.motDePasse} onFait={onSuivant} />
      ) : etapes.motDePasse ? (
        <EtapeMotDePasse onFait={onSuivant} />
      ) : (
        <EtapeEnrolement onFait={onSuivant} />
      )}
      <button type="button" onClick={onAnnuler} className="mt-5 text-[0.88rem] text-muted hover:text-fg">
        Annuler et se déconnecter
      </button>
    </>
  );
}
