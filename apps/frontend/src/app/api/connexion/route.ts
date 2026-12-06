// Connexion par e-mail et mot de passe, avec blocage après plusieurs essais ratés
// (audit de sécurité du 3 décembre).
//
// Le navigateur n'appelle plus Supabase Auth directement pour se connecter : il passe par ici.
// 1. le backend dit si l'e-mail ou l'adresse IP est bloqué (5 échecs par e-mail en 15 minutes,
//    20 par adresse IP) ;
// 2. on essaie le mot de passe auprès de Supabase Auth ;
// 3. le backend note le résultat ; en cas de réussite, le navigateur reçoit sa session.
// Le mot de passe n'est jamais gardé ni envoyé au backend.
import { NextResponse, type NextRequest } from "next/server";

type Etat = { bloque: boolean; attendre_s: number; essais_restants: number; provisoire_expire?: boolean };

async function backend(chemin: string, corps: unknown): Promise<Etat | null> {
  const url = process.env.BACKEND_URL;
  const jeton = process.env.BACKEND_TOKEN;
  // Sans backend (développement local), pas de compteur : Supabase limite déjà les essais par IP.
  if (!url || !jeton) return null;
  try {
    const r = await fetch(`${url.replace(/\/$/, "")}/${chemin}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
      body: JSON.stringify(corps),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    return r.ok ? ((await r.json()) as Etat) : null;
  } catch {
    // Backend endormi (offre gratuite de Render) : on ne bloque pas toute l'application ;
    // la limite de Supabase Auth par adresse IP reste active.
    return null;
  }
}

const minutes = (s: number) => Math.max(1, Math.ceil(s / 60));

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cle = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !cle) return NextResponse.json({ detail: "Configuration Supabase manquante." }, { status: 503 });

  const corps = (await req.json().catch(() => null)) as { email?: unknown; motDePasse?: unknown } | null;
  const email = typeof corps?.email === "string" ? corps.email.trim().toLowerCase() : "";
  const motDePasse = typeof corps?.motDePasse === "string" ? corps.motDePasse : "";
  if (!email || email.length > 254 || !motDePasse || motDePasse.length > 200) {
    return NextResponse.json({ detail: "E-mail ou mot de passe incorrect." }, { status: 400 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 64) || null;

  const avant = await backend("connexion/verifier", { email, ip });
  if (avant?.bloque) {
    return NextResponse.json(
      { detail: `Trop d'essais ratés. Réessayez dans ${minutes(avant.attendre_s)} minutes.` },
      { status: 429, headers: { "retry-after": String(avant.attendre_s) } },
    );
  }

  let r: Response;
  try {
    r = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: cle, "content-type": "application/json" },
      body: JSON.stringify({ email, password: motDePasse }),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json({ detail: "Pas de connexion au serveur d'authentification." }, { status: 502 });
  }
  const session = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string };

  // Supabase refuse aussi au-delà de sa propre limite (429) : ce n'est pas un mauvais mot de passe.
  if (r.status === 429) {
    return NextResponse.json({ detail: "Trop d'essais. Réessayez dans quelques minutes." }, { status: 429 });
  }
  const reussi = r.ok && !!session.access_token && !!session.refresh_token;
  const apres = await backend("connexion/resultat", { email, ip, reussi });
  if (!reussi) {
    if (apres?.bloque) {
      return NextResponse.json({ detail: `Trop d'essais ratés. Réessayez dans ${minutes(apres.attendre_s)} minutes.` }, { status: 429 });
    }
    const reste = apres && apres.essais_restants <= 2 ? ` Encore ${apres.essais_restants} essai${apres.essais_restants > 1 ? "s" : ""} avant un blocage de 15 minutes.` : "";
    return NextResponse.json({ detail: `E-mail ou mot de passe incorrect.${reste}` }, { status: 401 });
  }
  // Mot de passe provisoire non changé dans le délai (sql/30_premier_acces_double_auth.sql).
  if (apres?.provisoire_expire) {
    return NextResponse.json(
      { detail: "Votre mot de passe provisoire a expiré. Demandez-en un nouveau au pilotage." },
      { status: 403 },
    );
  }
  // Le navigateur ouvre sa session Supabase avec ces deux jetons (supabase.auth.setSession).
  return NextResponse.json(
    { access_token: session.access_token, refresh_token: session.refresh_token },
    { headers: { "cache-control": "no-store" } },
  );
}
