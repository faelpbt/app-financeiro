import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** Valida a sessão no servidor (RNF03). Todo acesso a dados parte do userId devolvido aqui. */
export async function requireUserId(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return user.id;
}
