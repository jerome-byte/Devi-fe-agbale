// Premier accès : la personne remplace son mot de passe provisoire par le sien
// (sql/30_premier_acces_double_auth.sql).
//
// 1. Supabase Auth change le mot de passe, avec le jeton de session de la personne (aucune clé
//    d'administration ici) ;
// 2. le backend lève l'obligation de changement et l'écrit au journal.
// Le mot de passe ne passe jamais par le backend.
import { NextResponse, type NextRequest } from "next/server";

/** Même règle que l'écran : 10 caractères au moins, avec des lettres et des chiffres. */
function motDePasseValable(m: string, email: string | undefined): string | null {
  if (m.length < 10) return "Le mot de passe doit faire 10 caractères au moins.";
  if (m.length > 128) return "Le mot de passe est trop long.";
  if (!/[a-zA-Z]/.test(m) || !/\d/.test(m)) return "Le mot de passe doit contenir des lettres et des chiffres.";
  if (email && m.toLowerCase().includes(email.split("@")[0].toLowerCase())) return "Le mot de passe ne doit pas contenir votre adresse e-mail.";
  return null;
}

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cle = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const backendUrl = process.env.BACKEND_URL;
  const jeton = process.env.BACKEND_TOKEN;
  const auth = req.headers.get("authorization");
  if (!url || !cle) return NextResponse.json({ detail: "Configuration Supabase manquante." }, { status: 503 });
  if (!auth?.startsWith("Bearer ")) return NextResponse.json({ detail: "Connexion requise." }, { status: 401 });

  const corps = (await req.json().catch(() => null)) as { motDePasse?: unknown } | null;
  const motDePasse = typeof corps?.motDePasse === "string" ? corps.motDePasse : "";
  const entetes = { apikey: cle, authorization: auth, "content-type": "application/json" };

  const u = await fetch(`${url}/auth/v1/user`, { headers: entetes, cache: "no-store" }).catch(() => null);
  if (!u?.ok) return NextResponse.json({ detail: "Session expirée : reconnectez-vous." }, { status: 401 });
  const utilisateur = (await u.json()) as { id: string; email?: string };

  const refus = motDePasseValable(motDePasse, utilisateur.email);
  if (refus) return NextResponse.json({ detail: refus }, { status: 422 });

  const r = await fetch(`${url}/auth/v1/user`, {
    method: "PUT",
    headers: entetes,
    body: JSON.stringify({ password: motDePasse }),
    cache: "no-store",
  }).catch(() => null);
  if (!r) return NextResponse.json({ detail: "Pas de connexion au serveur d'authentification." }, { status: 502 });
  if (!r.ok) {
    const e = (await r.json().catch(() => ({}))) as { error_code?: string; code?: string; msg?: string };
    const code = e.error_code ?? e.code;
    const detail =
      code === "same_password"
        ? "Choisissez un mot de passe différent du mot de passe provisoire."
        : code === "weak_password"
          ? "Mot de passe trop simple : allongez-le ou mélangez davantage lettres et chiffres."
          : code === "insufficient_aal"
            ? "Entrez d'abord le code de votre application d'authentification."
            : "Le mot de passe n'a pas pu être changé.";
    return NextResponse.json({ detail }, { status: r.status === 401 ? 401 : 422 });
  }

  // Sans backend (développement local), l'obligation reste : on le dit plutôt que de laisser croire que c'est fait.
  if (!backendUrl || !jeton) return NextResponse.json({ detail: "BACKEND_URL ou BACKEND_TOKEN non configuré." }, { status: 503 });
  const b = await fetch(`${backendUrl.replace(/\/$/, "")}/connexion/mot-de-passe-change`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
    body: JSON.stringify({ utilisateur: utilisateur.id }),
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  if (!b?.ok) {
    return NextResponse.json(
      { detail: "Mot de passe changé, mais le serveur ne l'a pas encore noté. Réessayez dans un instant." },
      { status: 502 },
    );
  }
  return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}
