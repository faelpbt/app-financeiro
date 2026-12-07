import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/server/auth";
import { OnboardingForm } from "./onboarding-form";

export default async function OnboardingPage() {
  const userId = await requireUserId();
  const settings = await prisma.userSettings.findUnique({ where: { userId } });
  if (settings) redirect("/");

  return (
    <main className="mx-auto flex min-h-screen max-w-md items-center p-4">
      <OnboardingForm />
    </main>
  );
}
