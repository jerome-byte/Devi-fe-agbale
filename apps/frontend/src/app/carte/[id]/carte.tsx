"use client";

import { ArrowLeft, Printer } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { LogoMarque } from "@/components/logo";
import { Bouton, Squelette } from "@/components/ui";
import { backend } from "@/lib/base";
import { dateCourte } from "@/lib/dates";
import { calendrierEnfant } from "@/lib/pev";
import { useEnfant, useStore } from "@/lib/store";
import { codeCarte } from "@/lib/utils";
import { nomCentreEnfant } from "@/lib/voix";

type ModeImpression = "cote-a-cote" | "recto-verso";

export function CarteImprimable({ id }: { id: string }) {
  const hydrate = useStore((s) => s.hydrate);
  const e = useEnfant(id);
  const [mode, setMode] = useState<ModeImpression>("cote-a-cote");
  if (!hydrate) return <Squelette className="m-10 h-80" />;
  if (!e) return <p className="p-10 text-center">Carte introuvable.</p>;
  const cal = calendrierEnfant(e, e.naissance);

  const imprimer = () => {
    // Noté au journal (carte perdue ou abîmée) ; l'impression ne dépend pas du réseau.
    backend(`app/enfants/${e.id}/reimpression`, "POST").catch(() => undefined);
    window.print();
  };

  return (
    <div className="min-h-dvh bg-app px-4 py-8 print:bg-white print:p-0">
      {mode === "recto-verso" && (
        <style>{`
          @media print {
            /* Chaque face garde exactement la même largeur qu'à l'écran (celle qu'elle a
               dans la grille à deux colonnes), pour que le texte et le QR code gardent
               la même taille et remplissent la carte de la même façon ; sans cette
               largeur fixe, la face s'étire sur toute la largeur de la feuille et le
               contenu paraît minuscule et perdu dedans. On se contente de les empiler,
               une face par page. */
            .carte-grille { display: block !important; }
            .carte-face {
              width: 372px !important;
              max-width: 372px !important;
              margin: 0 auto !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            .carte-face-recto { break-after: page; page-break-after: always; }
          }
        `}</style>
      )}
      <div className="pas-imprime mx-auto mb-6 flex max-w-3xl flex-wrap items-center justify-between gap-3">
        <Link href={`/enfant/${e.id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-fg">
          <ArrowLeft className="size-4" /> Retour au carnet
        </Link>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-line-strong p-1">
            <Bouton
              type="button"
              taille="sm"
              variante={mode === "cote-a-cote" ? "secondaire" : "fantome"}
              onClick={() => setMode("cote-a-cote")}
            >
              <span className="sm:hidden">Côte à côte</span>
              <span className="hidden sm:inline">Côte à côte (feuille A4)</span>
            </Bouton>
            <Bouton
              type="button"
              taille="sm"
              variante={mode === "recto-verso" ? "secondaire" : "fantome"}
              onClick={() => setMode("recto-verso")}
            >
              <span className="sm:hidden">Recto-verso</span>
              <span className="hidden sm:inline">Recto-verso (format carte)</span>
            </Bouton>
          </div>
          <Bouton onClick={imprimer} icone={Printer}>
            Imprimer
          </Bouton>
        </div>
      </div>

      <div className="carte-grille mx-auto grid max-w-3xl gap-6 print:max-w-none print:grid-cols-2 print:gap-4 md:grid-cols-2">
        {/* recto */}
        <div className="carte-face carte-face-recto relative aspect-[1.586] overflow-hidden rounded-[22px] bg-primary-800 p-5 text-white shadow-lg print:shadow-none">
          <div className="bg-grille absolute inset-0" />
          <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="relative h-[85%] w-[85%] opacity-[0.14]">
              <Image src="/images/filigrane-clair.png" alt="" fill unoptimized className="object-contain" />
            </div>
          </div>
          <div className="relative flex h-full flex-col">
            <div className="flex items-center gap-2">
              <LogoMarque className="size-7" />
              <span className="font-vitrine text-sm font-bold">ɖevi ƒe agbalẽ</span>
              <span className="ml-auto text-[10px] uppercase tracking-wider text-accent-300">Carte de suivi</span>
            </div>
            <div className="mt-auto flex items-end gap-4">
              <div className="rounded-xl bg-white p-2">
                <QRCodeSVG value={e.id} size={104} fgColor="#14211b" />
              </div>
              <div className="min-w-0 pb-1">
                <p className="font-vitrine text-2xl font-bold leading-tight">{e.prenom}</p>
                <p className="text-sm text-white/80">{e.nom}</p>
                <p className="mt-2 font-mono text-sm tracking-widest text-accent-300">{codeCarte(e.id)}</p>
              </div>
            </div>
          </div>
        </div>
        {/* verso */}
        <div className="carte-face relative aspect-[1.586] overflow-hidden rounded-[22px] border border-line bg-white p-5 text-[#1c1d1f] shadow-sm print:shadow-none">
          <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="relative h-[85%] w-[85%] opacity-[0.1]">
              <Image src="/images/filigrane-sombre.png" alt="" fill unoptimized className="object-contain" />
            </div>
          </div>
          <div className="relative">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#696a6e]">Rendez-vous de vaccination</p>
            <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px]">
              {cal.map((r) => (
                <li key={r.numero} className="flex justify-between border-b border-dashed border-line py-0.5">
                  <span className="font-semibold">{r.libelle}</span>
                  <span className="text-muted">{dateCourte(r.date)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] leading-snug text-muted">
              {nomCentreEnfant(e)} · Montrez cette carte à chaque visite. Le code ne contient aucune donnée personnelle.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
