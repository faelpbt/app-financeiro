# App Financeiro

Sistema Financeiro Pessoal MVP v1.0 — Next.js (App Router) + TypeScript + Tailwind + shadcn/ui + Recharts, Prisma + Supabase (PostgreSQL e Auth).

Requisitos e plano de entregas: `DRS - Sistema Financeiro Pessoal MVP v1.0.docx` (seção 11).

## Rodando localmente

```cmd
npm install
npx supabase init
npx supabase start
copy .env.example .env
```

Edite `.env` com a `anon key` mostrada pelo `supabase start`, depois:

```cmd
npm run db:migrate -- --name init
npm run db:rls
npm run dev
```

Publicação (Supabase Cloud + Vercel): veja `DEPLOY.md`.

Testes: `npm test` — checagem de tipos: `npm run typecheck`.
