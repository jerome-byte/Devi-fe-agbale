"use client";

import { useState } from "react";
import { Bouton, Champ } from "@/components/ui";
import { clientSupabase } from "@/lib/base";

export function FormulaireSuppression() {
  const [telephone, setTelephone] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [envoyee, setEnvoyee] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    if (!telephone.trim() && !email.trim()) {
      setErreur("Indiquez un numéro de téléphone ou une adresse e-mail.");
      return;
    }
    setEnvoi(true);
    setErreur(null);
    const { error } = await clientSupabase().rpc("demander_suppression", {
      p_telephone: telephone,
      p_email: email,
      p_message: message,
    });
    setEnvoi(false);
    if (error) setErreur(error.message);
    else setEnvoyee(true);
  }

  if (envoyee) {
    return (
      <p className="rounded-md border border-line-strong bg-card px-4 py-3">
        Demande enregistrée. Les données liées à ce numéro ou à cette adresse seront supprimées sous 7 jours.
      </p>
    );
  }

  return (
    <form onSubmit={envoyer} className="space-y-4">
      <Champ label="Numéro WhatsApp" aide="Avec l'indicatif, par exemple +228 90 00 00 00.">
        <input type="tel" autoComplete="tel" value={telephone} onChange={(e) => setTelephone(e.target.value)} className="input" />
      </Champ>
      <Champ label="Adresse e-mail" aide="Pour un compte agent, ou pour recevoir la confirmation.">
        <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
      </Champ>
      <Champ label="Précisions (facultatif)">
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} maxLength={2000} className="input h-auto py-2" />
      </Champ>
      {erreur && <p className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-[0.88rem] text-danger">{erreur}</p>}
      <Bouton type="submit" chargement={envoi}>
        Demander la suppression
      </Bouton>
    </form>
  );
}
