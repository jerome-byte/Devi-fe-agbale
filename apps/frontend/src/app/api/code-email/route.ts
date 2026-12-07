// Deuxième facteur par e-mail : envoi et vérification d'un code à 6 chiffres.
//
// Le navigateur ne fournit ni l'adresse e-mail ni l'identifiant de session :
// - le jeton Supabase est vérifié ici auprès de /auth/v1/user ;
// - le session_id est lu dans le jeton vérifié (claim requis par Supabase) ;
// - le backend reçoit l'identifiant utilisateur et ce session_id, et envoie le code
//   à l'adresse du profil.
import { NextResponse, type NextRequest } from "next/server";

// Buffer est utilisé pour décoder le session_id du jeton : runtime Node obligatoire.
export const runtime = "nodejs";

/** Décode le session_id du jeton d'accès Supabase (déjà vérifié par /auth/v1/user). */
function sessionIdDuJeton(jeton: string): string | null {
  const partie = jeton.split(".")[1];
  if (!partie) return null;
  try {
    const payload = JSON.parse(Buffer.from(partie, "base64url").toString("utf8")) as { session_id?: unknown };
    return typeof payload.session_id === "string" ? payload.session_id : null;
  } catch {
    return null;
  }
}

async function reponseBackend(reponse: Response) {
  const texte = await reponse.text().catch(() => "");
  let detail: string | undefined;
  try {
    detail = (JSON.parse(texte) as { detail?: string }).detail;
  } catch {
    detail = undefined;
  }
  // Visible dans les logs Vercel : permet de distinguer 404/502/500 sans exposer le jeton.
  console.error(`[code-email] backend ${reponse.status}: ${texte.slice(0, 300)}`);
  return NextResponse.json(
    { detail: detail ?? `La vérification par e-mail a échoué (HTTP ${reponse.status}).` },
    { status: reponse.status, headers: { "cache-control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cle = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const backendUrl = process.env.BACKEND_URL;
  const jetonBackend = process.env.BACKEND_TOKEN;
  const auth = req.headers.get("authorization");
  if (!url || !cle) return NextResponse.json({ detail: "Configuration Supabase manquante." }, { status: 503 });
  if (!backendUrl || !jetonBackend) return NextResponse.json({ detail: "Backend non configuré." }, { status: 503 });
  if (!auth?.startsWith("Bearer ")) return NextResponse.json({ detail: "Connexion requise." }, { status: 401 });

  const jeton = auth.slice("Bearer ".length);
  const corps = (await req.json().catch(() => null)) as { action?: unknown; code?: unknown } | null;
  const action = corps?.action;
  if (action !== "envoyer" && action !== "verifier") {
    return NextResponse.json({ detail: "Action inconnue." }, { status: 400 });
  }

  const entetes = { apikey: cle, authorization: `Bearer ${jeton}` };
  const u = await fetch(`${url}/auth/v1/user`, { headers: entetes, cache: "no-store" }).catch(() => null);
  if (!u?.ok) return NextResponse.json({ detail: "Session expirée : reconnectez-vous." }, { status: 401 });
  const utilisateur = (await u.json()) as { id?: string };
  const sessionId = sessionIdDuJeton(jeton);
  if (!utilisateur.id || !sessionId) {
    return NextResponse.json({ detail: "Session sans identifiant de connexion : reconnectez-vous." }, { status: 401 });
  }

  const chemin = action === "envoyer" ? "/connexion/code-email" : "/connexion/code-email/verifier";
  const corpsBackend =
    action === "envoyer"
      ? { utilisateur: utilisateur.id, session_id: sessionId }
      : { utilisateur: utilisateur.id, session_id: sessionId, code: typeof corps?.code === "string" ? corps.code : "" };

  let r: Response;
  try {
    r = await fetch(`${backendUrl.replace(/\/$/, "")}${chemin}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${jetonBackend}` },
      body: JSON.stringify(corpsBackend),
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    return NextResponse.json({ detail: "Backend injoignable : réessayez dans un instant." }, { status: 502 });
  }
  if (!r.ok) return reponseBackend(r);
  const texte = await r.text();
  try {
    return NextResponse.json(JSON.parse(texte), { headers: { "cache-control": "no-store" } });
  } catch {
    console.error(`[code-email] réponse backend non JSON (${r.status}): ${texte.slice(0, 300)}`);
    return NextResponse.json({ detail: "Réponse inattendue du backend." }, { status: 502 });
  }
}
