"use client";

import { useState } from "react";
import { Segmented } from "@/components/ui/segmented";
import { ThemeSelector } from "@/components/settings/theme-selector";

type Tab = "rec" | "cat" | "perfil";

/** Abas de Configurações (Recorrentes · Categorias · Perfil), como no protótipo. */
export function SettingsTabs({ recurring, categories, profile }: { recurring: React.ReactNode; categories: React.ReactNode; profile: React.ReactNode }) {
  const [tab, setTab] = useState<Tab>("rec");
  return (
    <div className="space-y-4">
      <div className="flex justify-center">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "rec", label: "Recorrentes" },
            { value: "cat", label: "Categorias" },
            { value: "perfil", label: "Perfil" },
          ]}
        />
      </div>
      <div className="space-y-4">{tab === "rec" ? recurring : tab === "cat" ? categories : (<>{profile}<ThemeSelector /></>)}</div>
    </div>
  );
}
