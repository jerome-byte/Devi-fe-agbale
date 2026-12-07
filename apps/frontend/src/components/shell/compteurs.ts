"use client";

import { useMemo } from "react";
import { prioriser } from "@/lib/regles";
import { useAuJour, useStore } from "@/lib/store";
import { nomCentreEnfant } from "@/lib/voix";

/** Enfants visibles selon le rôle : centre de l'agente, ou garderie de l'éducatrice. */
export function useEnfantsDuPerimetre() {
  const session = useStore((s) => s.session);
  const enfants = useStore((s) => s.enfants);
  return useMemo(() => {
    if (!session) return [];
    if (session.role === "educatrice") return enfants.filter((e) => e.garderie === session.lieu);
    if (session.role === "agent") return enfants.filter((e) => nomCentreEnfant(e) === session.lieu);
    return enfants;
  }, [enfants, session]);
}

export function useCompteurs() {
  const session = useStore((s) => s.session);
  const perimetre = useEnfantsDuPerimetre();
  const messages = useStore((s) => s.messages);
  const auJour = useAuJour();
  return useMemo(() => {
    // Notifications et compteurs de la cloche : agent de santé seulement.
    // L'éducatrice n'a ni cloche ni notifications ; le pilotage suit ses vues agrégées.
    if (session?.role !== "agent") {
      return { urgents: 0, reponses: 0, demandes: 0, liste: [], recentes: [] };
    }
    const role = "agent";
    const liste = prioriser(perimetre, auJour, role);
    const urgents = liste.filter((x) => x.alertes.some((a) => a.ton === "rouge" || a.ton === "orange")).length;
    const ids = new Set(perimetre.map((e) => e.id));
    // Empêchements à traiter : alertes « réponse 2 » ouvertes dans la base (fermées par le vaccin ou par l'agent).
    const reponses = perimetre.filter((e) => (e.alertesBase ?? []).some((a) => a.type === "reply_unavailable" && a.statut === "open")).length;
    // Questions et demandes d'aide : pour l'agent du centre seulement.
    const agent = session?.role === "agent";
    const demandes = agent ? perimetre.filter((e) => (e.demandes ?? []).some((d) => !d.traitee)).length : 0;
    // « J'ai compris » ne demande rien à l'agent : pas de notification.
    const recentes = messages
      .filter((m) => (m.reponse || (agent && m.retour && m.retour !== "compris")) && m.enfantId && ids.has(m.enfantId))
      .slice(0, 8);
    return { urgents, reponses, demandes, liste, recentes };
  }, [perimetre, messages, auJour, session?.role]);
}
