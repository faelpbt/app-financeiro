/** Estilo comum dos tooltips dos gráficos: acompanha o tema (claro/escuro). */
export const tooltipStyle = {
  contentStyle: {
    background: "hsl(var(--card))",
    border: "1px solid hsl(var(--border))",
    borderRadius: 12,
    color: "hsl(var(--foreground))",
    boxShadow: "0 8px 24px rgb(0 0 0 / 0.18)",
    fontSize: 13,
  },
  labelStyle: { color: "hsl(var(--muted-foreground))", fontWeight: 600, marginBottom: 4 },
  itemStyle: { padding: 0 },
} as const;
