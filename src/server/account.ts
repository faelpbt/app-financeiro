"use server";

import { redirect } from "next/navigation";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { prisma } from "@/lib/db";
import { isDeleteConfirmed } from "@/lib/account";
import { createClient } from "@/lib/supabase/server";
import { requireUserId } from "@/server/auth";
import type { ActionResult } from "@/server/transactions";

/**
 * RF14 / LGPD: exclusão definitiva da conta. Apaga os dados no banco e, em seguida, o usuário
 * no Supabase Auth (precisa da SUPABASE_SERVICE_ROLE_KEY, que fica só no servidor).
 */
export async function deleteAccountAction(confirmation: string): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!isDeleteConfirmed(confirmation)) return { ok: false, error: "Digite EXCLUIR para confirmar." };

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return { ok: false, error: "A exclusão de conta não está configurada neste ambiente (falta SUPABASE_SERVICE_ROLE_KEY)." };

  try {
    await prisma.$transaction([
      prisma.transaction.deleteMany({ where: { userId } }),
      prisma.recurringRule.deleteMany({ where: { userId } }),
      prisma.financialGoal.deleteMany({ where: { userId } }),
      prisma.debt.deleteMany({ where: { userId } }),
      prisma.creditCard.deleteMany({ where: { userId } }),
      prisma.category.deleteMany({ where: { userId } }),
      prisma.extraIncomeGoal.deleteMany({ where: { userId } }),
      prisma.userSettings.deleteMany({ where: { userId } }),
    ]);

    const admin = createAdminClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) return { ok: false, error: "Seus dados foram apagados, mas não consegui remover o login. Tente de novo." };
  } catch {
    return { ok: false, error: "Não consegui excluir a conta agora. Tente de novo." };
  }

  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
