# Mise en ligne du prototype

Trois guides, à suivre dans cet ordre :

1. [Backend sur Render](01-backend-render.md) : le service FastAPI qui envoie les messages WhatsApp. On le met d'abord en ligne en mode simulation.
2. [API WhatsApp de Meta](02-whatsapp-meta.md) : création de l'app Meta, numéro de test, jeton, webhook. À la fin, le backend passe en mode réel.
3. [Frontend sur Vercel](03-frontend-vercel.md) : l'application Next.js, branchée sur Supabase et sur le backend.

Le backend doit exister avant les deux autres : Meta a besoin de son adresse pour le webhook, et le frontend pour ses écritures.

## Qui parle à qui

```
                 lecture seule (clé anon)
  Navigateur  ─────────────────────────────►  Supabase (base de Cherif)
      │                                            ▲   ▲
      │ /api/backend/...                           │   │ run_rules, déclencheurs
      ▼                                            │   │
  Vercel (Next.js) ── jeton BACKEND_TOKEN ──►  Render (FastAPI) ◄──── webhook ──── Meta
                                                   │                                ▲
                                                   └────── messages audio ──────────┘
                                                                                    │
                                                                         téléphones de l'équipe
```

- La base décide quel message part et quand (table `messages`, statut `scheduled`).
- Le backend envoie (vocal, boutons, et le carnet en PDF après la bienvenue), puis enregistre les réponses : « 1 » / « 2 », boutons de retour, « 0 » pour les annonces.
- Le backend crée aussi les comptes (Supabase Auth, clé `service_role`) et envoie les e-mails (invitation, code de double authentification).
- Le frontend lit la base directement et passe par le backend pour écrire.

## Les secrets et où ils vont

| Secret | Où le trouver | Render | Vercel |
|---|---|---|---|
| Chaîne de connexion Postgres | Supabase, bouton **Connect** | `DATABASE_URL` | non |
| Clé `anon` (ou clé « publishable ») | Supabase, **Project Settings > API Keys** | non | `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| Jeton du backend | à inventer (`openssl rand -hex 24`) | `ADMIN_TOKEN` | `BACKEND_TOKEN` (même valeur) |
| Jeton WhatsApp | Meta, utilisateur système | `WHATSAPP_TOKEN` | non |
| Clé secrète de l'app Meta | Meta, **App settings > Basic** | `WHATSAPP_APP_SECRET` | non |
| Jeton de vérification du webhook | à inventer | `WHATSAPP_VERIFY_TOKEN` | non |
| Adresse et clé `service_role` de Supabase | Supabase, **Project Settings > API Keys** | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | non (jamais dans le frontend) |
| Accès Gmail (e-mails) | Google Cloud (API Gmail) ou mot de passe d'application | `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` (ou `SMTP_*`), `SMTP_UTILISATEUR` | non |
| Adresse publique de l'application | Vercel | `APP_URL` | non |

Aucun de ces secrets ne va dans git. Le mot de passe Supabase ajouté au `README.md` racine le 19 novembre en a été retiré, mais l'historique git garde les anciennes versions : le changer dans Supabase (**Project Settings > Database > Reset database password**), puis mettre à jour `DATABASE_URL` sur Render.

E-mails sur l'offre gratuite de Render : seule l'API Gmail marche, le SMTP y est bloqué (`apps/backend/README.md`, section « E-mails »).
