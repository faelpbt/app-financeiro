# Publicando o app (Supabase Cloud + Vercel)

Ordem: 1) Supabase, 2) banco, 3) Vercel, 4) login, 5) teste.

## 1. Supabase Cloud
1. Crie um projeto em supabase.com. Se São Paulo não aparecer no plano gratuito, use a região da América do Norte mais próxima (East US / N. Virginia). Guarde a senha do banco.
2. Em **Project Settings > API**, copie: Project URL, `anon` key e `service_role` key.
3. Em **Project Settings > Database > Connection string**, copie:
   - `DATABASE_URL`: Transaction pooler (porta 6543), acrescentando `?pgbouncer=true` no fim.
   - `DIRECT_URL`: Session pooler (porta 5432).

## 2. Banco (rode no CMD, na pasta do projeto)
Use variáveis só nesta janela, sem mexer no `.env` local:

```cmd
set DATABASE_URL=<DATABASE_URL da nuvem>
set DIRECT_URL=<DIRECT_URL da nuvem>
npx prisma migrate deploy
npm run db:rls
```

`migrate deploy` cria as tabelas; `db:rls` liga a segurança por linha e o gatilho de exclusão de conta.
Nunca use `prisma migrate reset` nem `migrate dev` apontando para a nuvem.

## 3. Vercel
1. Em vercel.com, **Add New > Project** e importe `faelpbt/app-financeiro`. Framework: Next.js.
2. Em **Settings > Environment Variables**, cadastre:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
   `DATABASE_URL`, `DIRECT_URL`, `GEMINI_API_KEY` (e `GEMINI_MODEL`, se quiser fixar o modelo).
3. Deploy. Anote a URL (ex.: `https://app-financeiro.vercel.app`).
4. Em **Settings > Functions**, escolha a mesma região do Supabase (para East US / N. Virginia, `iad1`). Banco e funções na mesma região deixam o app bem mais rápido.

## 4. Login
No Supabase, **Authentication > URL Configuration**:
- Site URL: a URL da Vercel.
- Redirect URLs: `https://SUA-URL.vercel.app/auth/callback`.

Login com Google:
1. No Google Cloud Console, crie um OAuth Client (tipo Web) com a URI de redirecionamento
   `https://<ref-do-projeto>.supabase.co/auth/v1/callback`.
2. Em **Authentication > Providers > Google**, ative e cole o Client ID e o Client Secret.

## 5. Teste
Abra a URL, entre (e-mail ou Google), faça o onboarding, lance uma despesa e leia um comprovante.
