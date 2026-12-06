"use client";

import { Mic, RotateCcw, Square, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LecteurAudio } from "./lecteur-audio";
import { Bouton } from "./ui";

export type Enregistrement = { audio: Blob; duree: number };

// Opus d'abord (Chrome, Firefox) ; Safari n'enregistre qu'en MP4/AAC. Le backend convertit tout en OGG/Opus.
const FORMATS = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm", "audio/mp4"];

type Etat = { etape: "pret" } | { etape: "enregistre"; debut: number } | { etape: "apercu"; url: string; duree: number } | { etape: "erreur"; texte: string };

function mmss(s: number) {
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

/**
 * Enregistrement d'une annonce au micro : démarrer, arrêter, écouter, refaire, supprimer.
 * S'arrête seul à `dureeMax` secondes.
 */
export function Enregistreur({ dureeMax, onChange }: { dureeMax: number; onChange: (e: Enregistrement | null) => void }) {
  const [etat, setEtat] = useState<Etat>({ etape: "pret" });
  const [ecoule, setEcoule] = useState(0);
  const enregistreur = useRef<MediaRecorder | null>(null);
  const flux = useRef<MediaStream | null>(null);
  const url = useRef<string | null>(null);
  const changement = useRef(onChange);
  useEffect(() => {
    changement.current = onChange;
  }, [onChange]);

  const libererMicro = () => {
    flux.current?.getTracks().forEach((t) => t.stop());
    flux.current = null;
  };
  const oublier = () => {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
  };

  useEffect(
    () => () => {
      if (enregistreur.current?.state === "recording") {
        enregistreur.current.onstop = null;
        enregistreur.current.stop();
      }
      libererMicro();
      oublier();
    },
    [],
  );

  const arreter = () => {
    if (enregistreur.current?.state === "recording") enregistreur.current.stop();
  };

  // Chronomètre, et arrêt automatique à la durée maximale.
  useEffect(() => {
    if (etat.etape !== "enregistre") return;
    const t = window.setInterval(() => {
      const s = (performance.now() - etat.debut) / 1000;
      setEcoule(s);
      if (s >= dureeMax) arreter();
    }, 200);
    return () => window.clearInterval(t);
  }, [etat, dureeMax]);

  const demarrer = async () => {
    oublier();
    changement.current(null);
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setEtat({ etape: "erreur", texte: "Ce navigateur ne permet pas d'enregistrer. Utilisez Chrome, Firefox ou Safari à jour." });
      return;
    }
    try {
      flux.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setEtat({ etape: "erreur", texte: "Micro refusé ou introuvable. Autorisez le micro pour ce site, puis réessayez." });
      return;
    }
    const format = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
    const r = new MediaRecorder(flux.current, format ? { mimeType: format } : undefined);
    const morceaux: Blob[] = [];
    const debut = performance.now();
    r.ondataavailable = (e) => {
      if (e.data.size) morceaux.push(e.data);
    };
    r.onstop = () => {
      libererMicro();
      const duree = Math.min(dureeMax, (performance.now() - debut) / 1000);
      const audio = new Blob(morceaux, { type: r.mimeType || format || "audio/webm" });
      if (duree < 1 || !audio.size) {
        setEtat({ etape: "erreur", texte: "Enregistrement trop court. Recommencez." });
        return;
      }
      url.current = URL.createObjectURL(audio);
      setEtat({ etape: "apercu", url: url.current, duree });
      changement.current({ audio, duree });
    };
    enregistreur.current = r;
    r.start(250);
    setEcoule(0);
    setEtat({ etape: "enregistre", debut });
  };

  const supprimer = () => {
    oublier();
    changement.current(null);
    setEtat({ etape: "pret" });
  };

  if (etat.etape === "enregistre") {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-2 font-medium text-danger">
          <span className="size-2.5 animate-pulse rounded-full bg-danger" aria-hidden /> Enregistrement
        </span>
        <span className="tnum text-[0.95rem]">
          {mmss(ecoule)} <span className="text-muted">/ {mmss(dureeMax)}</span>
        </span>
        <Bouton taille="sm" icone={Square} onClick={arreter}>
          Arrêter
        </Bouton>
      </div>
    );
  }

  if (etat.etape === "apercu") {
    return (
      <div className="space-y-2">
        <div className="max-w-sm">
          <LecteurAudio src={etat.url} duree={etat.duree} nbBarres={30} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Bouton taille="sm" variante="secondaire" icone={RotateCcw} onClick={() => void demarrer()}>
            Refaire
          </Bouton>
          <Bouton taille="sm" variante="secondaire" icone={Trash2} onClick={supprimer}>
            Supprimer
          </Bouton>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Bouton taille="sm" icone={Mic} onClick={() => void demarrer()}>
        Enregistrer
      </Bouton>
      {etat.etape === "erreur" && <p className="text-[0.85rem] text-danger">{etat.texte}</p>}
    </div>
  );
}
