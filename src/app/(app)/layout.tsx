import { redirect } from "next/navigation";
import { LogOut } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { BottomNav, SideNav, TopShortcuts } from "@/components/app-nav";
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
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r bg-card p-4 md:flex">
        <div className="space-y-6">
          <div className="px-3 text-lg font-semibold text-primary">Finanças</div>
          <SideNav />
        </div>
        <div className="space-y-2 px-1">
          <p className="truncate px-2 text-xs text-muted-foreground">{user.email}</p>
          <form action={signOut}>
            <Button type="submit" variant="ghost" size="sm" className="w-full justify-start">
              <LogOut className="h-4 w-4" /> Sair
            </Button>
          </form>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b bg-card px-4 py-3 md:hidden">
          <span className="font-semibold text-primary">Finanças</span>
          <div className="flex items-center gap-1">
            <TopShortcuts />
            <form action={signOut}>
              <Button type="submit" variant="ghost" size="icon" aria-label="Sair">
                <LogOut className="h-5 w-5" />
              </Button>
            </form>
          </div>
        </header>
        <main className="flex-1 p-4 pb-24 md:p-8 md:pb-8">{children}</main>
      </div>

      <BottomNav />
      <QuickAdd categories={categories} cards={cards} goals={goals} />
    </div>
  );
}
