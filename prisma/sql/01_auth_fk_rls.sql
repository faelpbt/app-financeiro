-- Rodar DEPOIS da primeira migração do Prisma (npm run db:rls). Idempotente.
--
-- 1) RLS em todas as tabelas: cada usuário só enxerga/altera as próprias linhas (RNF03).
-- 2) Exclusão de conta (RF14): em vez de uma FK para auth.users (que o Prisma Migrate não
--    aceita por atravessar schemas), um gatilho em auth.users apaga todos os dados do usuário.

-- Remove FKs antigas para auth.users, se existirem (versão anterior deste script).
DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'categories', 'credit_cards', 'recurring_rules', 'financial_goals',
    'debts', 'extra_income_goals', 'user_settings', 'transactions'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', t, t || '_user_id_auth_fkey');

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_own_rows', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())',
      t || '_own_rows', t
    );
  END LOOP;
END $$;

-- Exclusão em cascata ao apagar o usuário do Supabase Auth.
CREATE OR REPLACE FUNCTION public.delete_user_data()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.transactions       WHERE user_id = OLD.id;
  DELETE FROM public.recurring_rules    WHERE user_id = OLD.id;
  DELETE FROM public.financial_goals    WHERE user_id = OLD.id;
  DELETE FROM public.debts              WHERE user_id = OLD.id;
  DELETE FROM public.credit_cards       WHERE user_id = OLD.id;
  DELETE FROM public.categories         WHERE user_id = OLD.id;
  DELETE FROM public.extra_income_goals WHERE user_id = OLD.id;
  DELETE FROM public.user_settings      WHERE user_id = OLD.id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_deleted ON auth.users;
CREATE TRIGGER on_auth_user_deleted
  AFTER DELETE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.delete_user_data();

-- Formato de competência YYYY-MM
ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_competence_format;
ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_competence_format CHECK (competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
