// « Mot de passe oublié ? » (sql/39_mot_de_passe_oublie.sql).
//
// Le navigateur passe par ici, jamais directement par le backend :
// - action « envoyer » : le backend envoie un code à 6 chiffres si un compte actif existe avec
//   cette adresse ; la réponse est la même sinon (on ne révèle pas quelles adresses ont un compte) ;
// - action « changer » : avec l'adresse, le code et le nouveau mot de passe, le backend vérifie le
//   code et enregistre le mot de passe dans Supabase Auth.
// L'adresse IP accompagne chaque demande, pour limiter les demandes d'un même appareil.
import { NextResponse, type NextRequest } from "next/server";

/** Même règle que le premier accès : 10 caractères au moins, avec des lettres et des chiffres. */
function motDePasseValable(m: string, email: string): string | null {
  if (m.length < 10) return "Le mot de passe doit faire 10 caractères au moins.";
  if (m.length > 128) return "Le mot de passe est trop long.";
  if (!/[a-zA-Z]/.test(m) || !/\d/.test(m)) return "Le mot de passe doit contenir des lettres et des chiffres.";
  const locale = email.split("@")[0]?.toLowerCase();
  if (locale && m.toLowerCase().includes(locale)) return "Le mot de passe ne doit pas contenir votre adresse e-mail.";
  return null;
}

export async function POST(req: NextRequest) {
  const backendUrl = process.env.BACKEND_URL;
  const jeton = process.env.BACKEND_TOKEN;
  if (!backendUrl || !jeton) return NextResponse.json({ detail: "Serveur non configuré : demandez un nouveau mot de passe au pilotage." }, { status: 503 });

  const corps = (await req.json().catch(() => null)) as { action?: unknown; email?: unknown; code?: unknown; motDePasse?: unknown } | null;
  const action = corps?.action;
  const email = typeof corps?.email === "string" ? corps.email.trim().toLowerCase() : "";
  if (action !== "envoyer" && action !== "changer") return NextResponse.json({ detail: "Action inconnue." }, { status: 400 });
  if (!email || email.length > 254 || !email.includes("@")) return NextResponse.json({ detail: "Adresse e-mail invalide." }, { status: 400 });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 64) || null;

  let chemin = "connexion/mot-de-passe-oublie";
  let corpsBackend: Record<string, unknown> = { email, ip };
  if (action === "changer") {
    const code = typeof corps?.code === "string" ? corps.code.trim() : "";
    const motDePasse = typeof corps?.motDePasse === "string" ? corps.motDePasse : "";
    if (!/^\d{6}$/.test(code)) return NextResponse.json({ detail: "Le code fait 6 chiffres." }, { status: 400 });
    const refus = motDePasseValable(motDePasse, email);
    if (refus) return NextResponse.json({ detail: refus }, { status: 422 });
    chemin = "connexion/mot-de-passe-oublie/changer";
    corpsBackend = { email, ip, code, mot_de_passe: motDePasse };
  }

  let r: Response;
  try {
    r = await fetch(`${backendUrl.replace(/\/$/, "")}/${chemin}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
      body: JSON.stringify(corpsBackend),
      cache: "no-store",
      // L'offre gratuite de Render endort le backend : le premier appel peut être lent.
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    return NextResponse.json({ detail: "Serveur injoignable : réessayez dans un instant." }, { status: 502 });
  }
  const texte = await r.text().catch(() => "");
  let donnees: Record<string, unknown> = {};
  try {
    donnees = JSON.parse(texte) as Record<string, unknown>;
  } catch {
    donnees = {};
  }
  if (!r.ok) {
    const detail = typeof donnees.detail === "string" ? donnees.detail : `La demande a échoué (HTTP ${r.status}).`;
    // « Supabase Auth (422) : … » : message technique du serveur d'authentification.
    const lisible = detail.startsWith("Supabase Auth") ? "Le mot de passe n'a pas pu être enregistré : choisissez-en un autre." : detail;
    return NextResponse.json({ detail: lisible.charAt(0).toUpperCase() + lisible.slice(1) }, { status: r.status, headers: { "cache-control": "no-store" } });
  }
  return NextResponse.json(donnees, { headers: { "cache-control": "no-store" } });
}
