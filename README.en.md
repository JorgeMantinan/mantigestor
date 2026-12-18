# MantiGestor

> 🇬🇧 English · 🇪🇸 [Español](README.md)

[![Vercel](https://img.shields.io/badge/Vercel-mantigestor-000000?logo=vercel&logoColor=white)](https://mantigestor.vercel.app)

Management webapp for Spanish freelancers (autónomos): invoices, tax forms, payslips, rentals and documents in a single app, with AI invoice OCR and automatic tax return calculations. SaaS with BASIC (free) and paid PRO plans. Deployed in production and accessible with registration.

## Features

| Area | What it does |
|---|---|
| AI invoices | OCR (Tesseract.js) + AI (provider chain, see `lib/ia.ts`) to extract and validate data from a photo or PDF; issued and received invoices |
| Tax | Over 40 forms and calculators (303, 130, 111, 100, 347, 349, 190, 200, municipal capital gains, etc.) with automatic calculation, guides and PDF export |
| Reminders | Alerts for tax and invoice due dates (in-app and email via Resend), daily cron |
| Payslips and withholdings | IRPF withholding calculation (BASIC plan, no AI) |
| Rentals | Tenants, payments and deductible expenses |
| Documents | Dropzone upload, private Supabase buckets with signed URLs, automatic daily/weekly backup |
| Multi-person | Manage other people (spouse, family) from a single account, with email invitations |
| Subscriptions | BASIC and PRO plans with Stripe (checkout, portal, webhook); PayPal as an additional provider |
| Conversions | Document conversion (BASIC plan, no AI) |

## Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router) + React 19 + strict TypeScript, Tailwind CSS, shadcn/ui, Lucide |
| Backend | Next.js Route Handlers + Server Actions, Zod validation |
| Data | PostgreSQL (Supabase) + Prisma 5 |
| Auth | Supabase Auth (email and Google OAuth) |
| AI | Configurable provider chain (`IA_CADENA`, single client `lib/ia.ts`): slots `paga` (OpenCode Go), `gratis` (OpenRouter) and `local` (Ollama) with automatic fallback; Anthropic only for backwards compatibility |
| Payments | Stripe (+ PayPal as subscription provider) |
| Email / Push | Resend, Web Push (VAPID) |
| Rate limiting | In-memory (Upstash Redis optional) |
| Scheduled tasks | Vercel crons (Trigger.dev not used) |
| Monorepo | Turborepo + pnpm workspaces |
| Testing | Vitest (unit) + Playwright (E2E) |

## Structure

```
mantigestor/
├── apps/
│   └── web/               Next.js: app router, api routes, e2e (Playwright)
├── packages/
│   ├── database/          Prisma schema, migraciones, scripts (RLS, SQL multi-sentencia)
│   ├── types/             Tipos y DTOs compartidos (TypeScript estricto)
│   └── utils/             Utilidades puras: fiscal, validaciones (Zod), formateadores, suscripción
├── turbo.json             Pipeline: dev · build · lint · typecheck · test
└── vitest.config.ts       Configuración de tests unitarios (utils + types)
```

## Requirements

- Node.js >= 20
- pnpm 11
- Supabase project (PostgreSQL database)
- AI credentials per `.env.example`: the `IA_CADENA` chain with the slots `paga` (OpenCode Go), `gratis` (OpenRouter) and `local` (Ollama); `ANTHROPIC_API_KEY` works as backwards compatibility
- Stripe and/or PayPal accounts (optional; without them the app shows "Coming soon")

## Getting started

```bash
pnpm install
cp .env.example .env.local    # rellena Supabase, IA, Stripe, etc.
pnpm db:push                  # sincroniza el esquema Prisma con Supabase
pnpm dev                      # turbo dev → http://localhost:3000
```

Useful commands:

```bash
pnpm --filter=web build       # build de producción de la web
pnpm db:generate              # regenerar el cliente Prisma
pnpm typecheck                # TypeScript check global
pnpm --filter=web lint        # lint de la web
```

To run multi-statement SQL (migrations with `DO $$`), use the `run-sql-pg.ts` script in `packages/database` (not `prisma db execute`):

```bash
pnpm --filter=database exec -- dotenv -e ../../.env.local -- tsx scripts/run-sql-pg.ts prisma/migrations/<x>/migration.sql
```

## Tests

```bash
pnpm --filter=utils test      # tests unitarios de utils (fiscal, validaciones): 383 tests
pnpm --filter=web test        # tests unitarios de la web: 56 tests
pnpm test                     # todos (turbo)
pnpm test:e2e                 # E2E con Playwright (14 specs: auth, navigation, fiscal, etc.)
pnpm test:e2e:ui              # E2E en modo interactivo
```

Coverage:

- Utils + types: configured in the root `vitest.config.ts` (thresholds 80/80/75)
- Web: `pnpm --filter=web exec vitest run --coverage` (no thresholds)

## Environment variables

Defined in `.env.example` (copy to `.env.local` at the root):

| Group | Variables |
|---|---|
| Supabase | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| Database | `DATABASE_URL`, `DIRECT_URL` |
| AI (provider chain) | `IA_CADENA` (attempt order, e.g. `paga,gratis,local`), `IA_PAGA_URL`/`IA_PAGA_KEY`/`IA_PAGA_MODELO` (OpenCode Go), `IA_GRATIS_URL`/`IA_GRATIS_KEY`/`IA_GRATIS_MODELO` (OpenRouter), `IA_LOCAL_URL`/`IA_LOCAL_MODELO` (Ollama), optional `IA_TIMEOUT_MS`, `IA_<SLOT>_TIMEOUT_MS`, `IA_PAGA_PRIMERO_CORREOS` and `IA_<SLOT>_FORMATO` |
| AI (backwards compatibility) | `ANTHROPIC_API_KEY` (without the chain: used as the `paga` slot in Anthropic format) |
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_PRO_PRICE_ID` |
| Email (Resend) | `RESEND_API_KEY`, `EMAIL_FROM` ✱ |
| Crons (Vercel) | `CRON_SECRET` ✱ |
| Web Push (VAPID) | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` |
| App | `NEXT_PUBLIC_APP_URL` |
| Upstash (optional) | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` |

✱ Not in `.env.example` but used by the code: `RESEND_API_KEY` and `EMAIL_FROM` (transactional emails; if `RESEND_API_KEY` is missing, sends are skipped without breaking the flow) and `CRON_SECRET` (authentication for the 9 Vercel crons, see the next section).

## Crons (Vercel)

9 crons scheduled in `apps/web/vercel.json` (inside the Root Directory; all authenticated with `CRON_SECRET` via `verificarCron`):

| Route | Schedule (UTC) | What it does |
|---|---|---|
| `/api/cron/recordatorios-plazos` | `0 7 * * *` | Email with today's/tomorrow's tax deadlines |
| `/api/cron/recordatorios-facturas` | `0 8 * * *` | One email per issued invoice due in the next 7 days |
| `/api/cron/generar-facturas-recurrentes` | `0 6 * * *` | Generates automatic invoices from recurring templates |
| `/api/cron/auto-backup` | `0 3 * * *` | Daily CSV backup to the private `backups` bucket + in-app notification |
| `/api/cron/push-notifications` | `0 9 * * *` | Web Push of tax calendar deadlines to subscribers |
| `/api/cron/recordatorios-cobro` | `0 10 * * *` | Alert for overdue unpaid invoices (one email per client) |
| `/api/cron/alertas-inteligentes` | `0 9 * * 1` | Weekly business alerts email (pending and overdue, VAT gap, expense/income ratio, inactivity) |
| `/api/cron/generar-modelos-trimestrales` | `0 6 1 1,4,7,10 *` | Recalculates the 303/111/130 forms for the closed quarter and notifies |
| `/api/cron/backup-semanal` | `0 2 * * 0` | Full weekly backup (JSON to the bucket + email attachment) |

Distributed lock in the DB (`cron_locks`, `lib/cron-lock.ts`) so that two lambdas can't run the same cron at the same time.

## Deployment

- Repository: `github.com/JorgeMantinan/mantigestor`
- Vercel in production, auto-deploy on every push to `master`
- **No prior CI**: the repo has no GitHub Actions (no CI badge); the deploy is automatic on every push to `master` via Vercel, with no intermediate pipeline
- Root Directory in Vercel: `apps/web` (configured in the Dashboard)
- Build Command: `cd ../.. && npx turbo build --filter=web`; Output: `.next`; Install: `cd ../.. && pnpm install`
- `vercel.json` (crons) lives in `apps/web/`, not at the root
- Environment variables configured in Vercel (Production)

## Status

- Running in production: 77 pages + 54 API routes, build with no errors; MVP nearly complete
- Multi-person, AI OCR, tax forms with PDF export, automatic backups and reminders implemented
- Stripe integrated (checkout, portal, webhook); it's optional: without the variables, the payments section shows "Coming soon"
- Resend without a verified domain can only send to the Resend account's own email
- Declared pending: offline mode, digital signature / TicketBAI, WhatsApp alerts, direct accounting export to AEAT; Expo mobile app not started

## License

Visible code under [PolyForm Noncommercial 1.0.0](LICENSE): personal, learning or research use allowed; any commercial use requires express authorization. © 2026 Jorge Mantiñán Montero.

The calculated tax data are for guidance only and do not replace a tax advisor.
