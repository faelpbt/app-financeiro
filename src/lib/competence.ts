/** Competência = mês de referência no formato "YYYY-MM". Fuso padrão: America/Belem (RNF06). */

const TIME_ZONE = "America/Belem";

/** Data de hoje (YYYY-MM-DD) no fuso de Belém. */
export function todayBelem(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function currentCompetence(date = new Date()): string {
  return todayBelem(date).slice(0, 7);
}

export function addMonths(competence: string, delta: number): string {
  const [y, m] = competence.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  const year = Math.floor(idx / 12);
  const month = (idx % 12) + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function isValidCompetence(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** "2027-02" → "fevereiro de 2027" */
export function competenceLabel(competence: string): string {
  const [y, m] = competence.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}

/** Data pura para o campo @db.Date do Prisma. */
export function toDbDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

export function fromDbDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
