"use client";

import { MotionConfig } from "motion/react";
import { useEffect } from "react";
import { InstallerApp } from "@/components/installer-app";
import { appliquerTheme, usePrefs } from "@/lib/prefs";
import { CONFIG_SUPABASE_OK } from "@/lib/base";
import { useStore } from "@/lib/store";

export function Providers({ children }: { children: React.ReactNode }) {
  const theme = usePrefs((s) => s.theme);

  useEffect(() => {
    usePrefs.persist.rehydrate();
    if (!CONFIG_SUPABASE_OK) return;
    useStore.persist.rehydrate();
    // Les envois et les réponses WhatsApp arrivent par le backend : on relit la base régulièrement.
    const minuterie = setInterval(() => void useStore.getState().rafraichir(), 15_000);
    return () => clearInterval(minuterie);
  }, []);

  useEffect(() => {
    // tant que les préférences ne sont pas relues, on garde le thème posé par le script de <head>
    if (!usePrefs.persist.hasHydrated()) return;
    const actuel = usePrefs.getState().theme;
    appliquerTheme(actuel);
    if (actuel !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const maj = () => appliquerTheme("system");
    mq.addEventListener("change", maj);
    return () => mq.removeEventListener("change", maj);
  }, [theme]);

  // L'application fonctionne uniquement avec Supabase : sans ses clés, on le dit clairement
  // au lieu d'afficher des écrans vides.
  if (!CONFIG_SUPABASE_OK) {
    return (
      <main className="grid min-h-screen place-items-center bg-app p-6">
        <div className="max-w-md rounded-lg border border-line bg-card p-6">
          <h1 className="text-lg font-semibold">Configuration manquante</h1>
          <p className="mt-2 text-[0.92rem] text-muted">
            L&apos;application a besoin de Supabase. Copiez <code>apps/frontend/.env.example</code> en <code>.env.local</code>, renseignez
            NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY, puis relancez le serveur.
          </p>
        </div>
      </main>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      {children}
      <InstallerApp />
    </MotionConfig>
  );
}
