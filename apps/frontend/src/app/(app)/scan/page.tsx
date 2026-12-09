"use client";

import { Building2, Camera, CameraOff, CheckCircle2, Keyboard, Loader2, Printer, QrCode, ScanLine } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";
import { useEnfantsDuPerimetre } from "@/components/shell/compteurs";
import { Bouton, Carte, CarteEntete, Champ, EntetePage, Pastille, Selecteur } from "@/components/ui";
import { libelleAge } from "@/lib/dates";
import { useAuJour, useStore, type MotifHorsCentre } from "@/lib/store";
import { cn, codeCarte } from "@/lib/utils";

type Scanner = { stop: () => Promise<void>; clear: () => void; isScanning: boolean };

const RE_DV = /DV-[A-Z0-9]{6}/i;
const RE_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Le QR contient l'identifiant de l'enfant (DV-XXXXXX en local, UUID en base), parfois dans une URL. */
function extraireCode(brut: string) {
  const t = brut.trim();
  return (t.match(RE_UUID)?.[0] ?? t.match(RE_DV)?.[0] ?? t).toLowerCase();
}

/**
 * Code complet, ou début du code (au moins 6 caractères) s'il ne désigne qu'un enfant.
 * La carte d'un dossier réuni dans un autre (anti-doublon) mène au dossier gardé.
 */
function trouverEnfant<T extends { id: string; anciensIds?: string[] }>(enfants: T[], code: string) {
  if (!code) return undefined;
  const ids = (x: T) => [x.id, ...(x.anciensIds ?? [])].map((i) => i.toLowerCase());
  const exact = enfants.find((x) => ids(x).includes(code));
  if (exact || code.length < 6) return exact;
  const debut = enfants.filter((x) => ids(x).some((i) => i.startsWith(code)));
  return debut.length === 1 ? debut[0] : undefined;
}

/** Carte perdue ou abîmée : retrouver l'enfant par le numéro de la mère, puis réimprimer sa carte. */
function CartePerdue() {
  const perimetre = useEnfantsDuPerimetre();
  const auJour = useAuJour();
  const [telephone, setTelephone] = useState("");
  const chiffres = telephone.replace(/\D/g, "");
  const trouves = chiffres.length >= 6 ? perimetre.filter((e) => e.mere.telephone.replace(/\D/g, "").endsWith(chiffres.slice(-8))) : [];
  return (
    <Carte>
      <CarteEntete titre="Carte perdue ?" description="Retrouvez l'enfant par le numéro de la mère, puis réimprimez sa carte" icone={Printer} />
      <div className="p-4">
        <input value={telephone} onChange={(e) => setTelephone(e.target.value)} inputMode="tel" placeholder="Numéro de la mère, ex. 90 12 34 56" className="input" aria-label="Numéro de la mère" />
        {chiffres.length >= 6 && (
          <ul className="mt-3 divide-y divide-line rounded-md border border-line">
            {trouves.length ? (
              trouves.map((e) => (
                <li key={e.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {e.prenom} {e.nom}
                    </span>
                    <span className="block text-[0.82rem] text-muted">{libelleAge(e.naissance, auJour)}</span>
                  </span>
                  <Link href={`/carte/${e.id}`} className="inline-flex items-center gap-1.5 text-[0.88rem] font-medium text-brand-fg hover:underline">
                    <Printer size={15} /> Réimprimer
                  </Link>
                </li>
              ))
            ) : (
              <li className="px-3 py-2 text-[0.88rem] text-muted">Aucun enfant avec ce numéro dans votre périmètre.</li>
            )}
          </ul>
        )}
      </div>
    </Carte>
  );
}

export default function Scan() {
  const router = useRouter();
  const role = useStore((s) => s.session?.role);
  const dernier = useStore((s) => s.dernierInscrit);
  const pointer = useStore((s) => s.pointer);
  const ouvrirHorsCentre = useStore((s) => s.ouvrirHorsCentre);
  const perimetre = useEnfantsDuPerimetre();
  const auJour = useAuJour();
  const [camera, setCamera] = useState<"off" | "demarrage" | "on" | "erreur">("off");
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [trouve, setTrouve] = useState<string | null>(null);
  // Agent : code d'un enfant qui n'est pas suivi dans son centre (sql/31_acces_hors_centre.sql).
  const [horsCentre, setHorsCentre] = useState<string | null>(null);
  const [motif, setMotif] = useState<MotifHorsCentre>("vaccination");
  const [ouverture, setOuverture] = useState(false);
  const scanner = useRef<Scanner | null>(null);
  const enCours = useRef(false);

  const arreter = async () => {
    const s = scanner.current;
    scanner.current = null;
    if (s?.isScanning) {
      try {
        await s.stop();
        s.clear();
      } catch {}
    }
    setCamera((c) => (c === "erreur" ? c : "off"));
  };

  const ouvrir = (brut: string) => {
    if (enCours.current) return; // la caméra lit le même QR plusieurs fois par seconde
    const code = extraireCode(brut);
    // Toujours chercher dans le périmètre (pas dans tous les enfants chargés) : c'est déjà
    // le même ensemble grâce à la RLS, mais on ne s'en remet pas qu'à elle.
    const e = trouverEnfant(perimetre, code);
    if (!e && role === "agent" && code.length >= 8) {
      setErreur(null);
      setHorsCentre(code);
      void arreter();
      return;
    }
    if (!e) {
      const ou = role === "educatrice" ? "votre garderie" : role === "agent" ? "votre centre" : "votre zone";
      setErreur(code ? `Aucun enfant de ${ou} avec le code ${code}.` : "Saisissez le code de la carte.");
      return;
    }
    enCours.current = true;
    setErreur(null);
    setHorsCentre(null);
    setTrouve(e.id);
    if (role === "educatrice" && !e.presences.includes(auJour)) pointer(e.id);
    void arreter();
    setTimeout(() => router.push(`/enfant/${e.id}?scan=1`), 700);
  };

  const ouvrirAutreCentre = async () => {
    if (!horsCentre) return;
    setOuverture(true);
    setErreur(null);
    try {
      const r = await ouvrirHorsCentre(horsCentre, motif);
      router.push(`/enfant/${r.id}?scan=1`);
    } catch (e) {
      setErreur((e as Error).message.replace(/^Backend \(\d+\) : /, ""));
      setOuverture(false);
    }
  };

  const demarrer = async () => {
    setCamera("demarrage");
    setErreur(null);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const s = new Html5Qrcode("lecteur-qr", { verbose: false });
      scanner.current = s as unknown as Scanner;
      await s.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: (w, h) => ({ width: Math.min(w, h) * 0.7, height: Math.min(w, h) * 0.7 }) },
        (texte) => ouvrir(texte),
        () => {},
      );
      setCamera("on");
    } catch {
      setCamera("erreur");
      setErreur("Impossible d'ouvrir la caméra. Autorisez l'accès, ou saisissez le code de la carte.");
    }
  };

  useEffect(() => {
    return () => {
      void arreter();
    };
  }, []);

  const cartes = [...perimetre.filter((e) => e.id === dernier), ...perimetre.filter((e) => e.demo && e.id !== dernier), ...perimetre.filter((e) => !e.demo)].slice(0, 6);
  const enfantTrouve = perimetre.find((e) => e.id === trouve);

  return (
    <>
      <EntetePage
        titre="Scanner une carte"
        description={role === "educatrice" ? "Le scan note l'arrivée de l'enfant et ouvre sa fiche." : "Le carnet s'ouvre avec le vaccin du jour déjà prérempli."}
        ariane={[{ libelle: "Suivi des enfants" }, { libelle: "Scanner une carte" }]}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <Carte className="overflow-hidden">
          <CarteEntete
            titre="Caméra"
            icone={Camera}
            action={
              camera === "on" ? (
                <Bouton taille="sm" variante="secondaire" icone={CameraOff} onClick={arreter}>
                  Éteindre
                </Bouton>
              ) : undefined
            }
          />
          <div className="relative aspect-square bg-dark-950 sm:aspect-[4/3] lg:aspect-square">
            <div id="lecteur-qr" className="absolute inset-0 [&_video]:h-full [&_video]:w-full [&_video]:object-cover" />
            {camera !== "on" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-grille p-8 text-center text-white">
                <span className="grid size-14 place-items-center rounded-full bg-white/10">
                  {camera === "demarrage" ? <Loader2 className="size-6 animate-spin" /> : camera === "erreur" ? <CameraOff className="size-6" /> : <QrCode className="size-6" />}
                </span>
                <p className="mt-3 font-semibold">{camera === "demarrage" ? "Ouverture de la caméra..." : "Caméra éteinte"}</p>
                <p className="mt-1 max-w-xs text-[0.88rem] text-white/60">Placez la carte de l&apos;enfant dans le cadre. Le scan se fait tout seul.</p>
                {camera !== "demarrage" && (
                  <Bouton variante="accent" className="mt-4" icone={ScanLine} onClick={demarrer}>
                    Allumer la caméra
                  </Bouton>
                )}
              </div>
            )}
            <div className="pointer-events-none absolute inset-[16%]">
              {["left-0 top-0 border-l-[3px] border-t-[3px] rounded-tl-xl", "right-0 top-0 border-r-[3px] border-t-[3px] rounded-tr-xl", "bottom-0 left-0 border-b-[3px] border-l-[3px] rounded-bl-xl", "bottom-0 right-0 border-b-[3px] border-r-[3px] rounded-br-xl"].map((c) => (
                <span key={c} className={cn("absolute size-10 border-accent-400", c)} />
              ))}
            </div>
            {enfantTrouve && (
              <div className="absolute inset-0 z-10 flex animate-fade-in flex-col items-center justify-center bg-primary-800/95 text-white">
                <CheckCircle2 className="size-12 text-accent-300" />
                <p className="mt-3 text-xl font-semibold">
                  {enfantTrouve.prenom} {enfantTrouve.nom}
                </p>
                <p className="text-white/70">Ouverture du carnet...</p>
              </div>
            )}
          </div>
        </Carte>

        <div className="space-y-4">
          <Carte>
            <CarteEntete titre="Saisir le code de la carte" description="Si la caméra ne marche pas" icone={Keyboard} />
            <form
              className="flex gap-2 p-4"
              onSubmit={(e) => {
                e.preventDefault();
                ouvrir(code);
              }}
            >
              <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code sous le QR, ex. 0D49633F" className="input font-mono tracking-wider" aria-label="Code de la carte" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
              <Bouton type="submit" disabled={code.length < 4}>
                Ouvrir
              </Bouton>
            </form>
            {erreur && <p className="-mt-2 px-4 pb-3 text-[0.88rem] text-danger">{erreur}</p>}
          </Carte>

          {horsCentre && (
            <Carte className="border-warn/40">
              <CarteEntete
                titre="Enfant d'un autre centre ou d'une garderie ?"
                description={`Aucun enfant de votre centre avec le code ${horsCentre.toUpperCase()}`}
                icone={Building2}
              />
              <div className="space-y-3 p-4">
                <p className="text-[0.9rem] text-fg-soft">
                  Si la mère est devant vous avec la carte, vous pouvez ouvrir le carnet pour aujourd&apos;hui. L&apos;ouverture est notée au journal. Un enfant inscrit par une garderie
                  n&apos;est pas encore suivi par un centre de santé : vous pourrez le rattacher au vôtre depuis son carnet.
                </p>
                <Champ label="Motif de la visite">
                  <Selecteur value={motif} onChange={(e) => setMotif(e.target.value as MotifHorsCentre)}>
                    <option value="vaccination">Vaccination</option>
                    <option value="pesee">Pesée</option>
                    <option value="consultation">Consultation</option>
                    <option value="autre">Autre</option>
                  </Selecteur>
                </Champ>
                <div className="flex flex-wrap gap-2">
                  <Bouton disabled={ouverture} onClick={() => void ouvrirAutreCentre()}>
                    {ouverture ? "Ouverture…" : "Ouvrir le carnet"}
                  </Bouton>
                  <Bouton variante="secondaire" disabled={ouverture} onClick={() => setHorsCentre(null)}>
                    Annuler
                  </Bouton>
                </div>
              </div>
            </Carte>
          )}

          <CartePerdue />

          <Carte>
            <CarteEntete titre="Cartes de démonstration" description="Sans caméra, cliquez sur une carte pour simuler le scan" icone={QrCode} />
            <ul className="grid gap-px bg-line sm:grid-cols-2">
              {cartes.map((e) => (
                <li key={e.id} className="bg-card">
                  <button onClick={() => ouvrir(e.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-card-muted">
                    <span className="rounded border border-line bg-white p-1">
                      <QRCodeSVG value={e.id} size={44} fgColor="#1c1d1f" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {e.prenom} {e.nom}
                      </span>
                      <span className="block truncate text-[0.82rem] text-muted">
                        {libelleAge(e.naissance, auJour)} · <span className="font-mono">{codeCarte(e.id)}</span>
                      </span>
                    </span>
                    {e.id === dernier && (
                      <Pastille ton="brand" taille="sm">
                        Nouveau
                      </Pastille>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </Carte>
        </div>
      </div>
    </>
  );
}
