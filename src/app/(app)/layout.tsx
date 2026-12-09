import { redirect } from "next/navigation";
import { LogOut, Wallet } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { BottomNav, SideNav } from "@/components/app-nav";
import { QuickAdd } from "@/components/quick-add";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { getCategories } from "@/server/month";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");
  const settings = await prisma.userSettings.findUnique({ where: { userId: user.id } });
  if (!settings) redirect("/onboarding");
  const categories = await getCategories(user.id);
  const cards = await prisma.creditCard.findMany({
    where: { userId: user.id, active: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, closingDay: true },
  });

  const goals = await prisma.financialGoal.findMany({
    where: { userId: user.id, status: "ACTIVE", isSinkingFundGoal: false },
    orderBy: [{ isEmergencyFund: "desc" }, { title: "asc" }],
    select: { id: true, title: true },
  });

  return (
    <div className="min-h-screen md:flex">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col justify-between border-r bg-card p-4 md:flex">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-2 pt-1">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand text-white">
              <Wallet className="h-5 w-5" />
            </span>
            <span className="text-base font-extrabold leading-tight tracking-tight">Finanças<br />Pessoais</span>
          </div>
          <SideNav />
        </div>
        <div className="space-y-2 border-t px-1 pt-3">
          <p className="truncate px-2 text-sm font-semibold">{user.email}</p>
          <form action={signOut}>
            <Button type="submit" variant="ghost" size="sm" className="w-full justify-start text-muted-foreground">
              <LogOut className="h-4 w-4" /> Sair
            </Button>
          </form>
        </div>
      </aside>

      <main className="min-w-0 flex-1 pb-24 md:pb-8">{children}</main>

      <BottomNav />
      <QuickAdd categories={categories} cards={cards} goals={goals} receiptConsent={Boolean(settings.receiptConsentAt)} />
    </div>
  );
}
