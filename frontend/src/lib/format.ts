// SOLO formato de presentación (céntimos → display). NUNCA hace sumas ni aritmética
// de negocio: todo cálculo de dinero vive en el backend.

const MINOR_UNITS: Record<string, number> = {
  COP: 2,
  USD: 2,
  EUR: 2,
  CLP: 0,
  JPY: 0,
};

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

export function minorFactor(currency = "COP"): number {
  return 10 ** (MINOR_UNITS[currency] ?? 2);
}

export function hasCents(amountMinor: number, currency = "COP"): boolean {
  return amountMinor % minorFactor(currency) !== 0;
}

// Los céntimos se omiten solo cuando son cero; en una columna, `showCents` los fuerza
// en todas las filas para que las cifras queden alineadas.
export function formatMoney(
  amountMinor: number,
  currency = "COP",
  showCents = hasCents(amountMinor, currency),
): string {
  const factor = minorFactor(currency);
  const n = Math.abs(amountMinor);
  const major = Math.trunc(n / factor).toLocaleString("es-CO");
  const cents = showCents && factor > 1 ? `,${String(n % factor).padStart(2, "0")}` : "";
  const body = currency === "COP" ? `$\u00a0${major}${cents}` : `${major}${cents}\u00a0${currency}`;
  return `${amountMinor < 0 ? "\u2212" : ""}${body}`;
}

export function formatPercent(ratio: number): string {
  return `${Math.round(ratio * 100)}\u00a0%`;
}

// "2026-12" → "diciembre de 2026"
export function formatMonth(yearMonth: string): string {
  const [y, m] = yearMonth.split("-");
  return `${MONTHS[Number(m) - 1]} de ${y}`;
}

// "2026-12" → "dic"
export function shortMonth(yearMonth: string): string {
  return MONTHS[Number(yearMonth.slice(5, 7)) - 1].slice(0, 3);
}

// "2026-12-03" → "3 dic 2026" (sin pasar por Date: la zona horaria podría correr el día)
export function formatDate(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${shortMonth(iso)} ${iso.slice(0, 4)}`;
}

export function shiftMonth(yearMonth: string, delta: number): string {
  const index = Number(yearMonth.slice(0, 4)) * 12 + Number(yearMonth.slice(5, 7)) - 1 + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

// El backend escribe "2026-11" y "143.099,00 COP"; aquí se muestran como en el resto de la
// app. Solo cambia la escritura: las cifras son las mismas.
export function humanizeAnswer(text: string): string {
  return text
    .replace(/\b\d{4}-(?:0[1-9]|1[0-2])\b(?!-\d)/g, formatMonth)
    .replace(
      /(-?)\b(\d{1,3}(?:\.\d{3})*),(\d{2}) COP\b/g,
      (_, sign, major, cents) =>
        `${sign ? "\u2212" : ""}$\u00a0${major}${cents === "00" ? "" : `,${cents}`}`,
    );
}

// Marcas redondas del eje de dinero, en unidades menores, que cubren de `min` a `max`.
export function moneyTicks(min: number, max: number): number[] {
  const span = Math.max(max, 0) - Math.min(min, 0) || 1;
  const power = 10 ** Math.floor(Math.log10(span / 5));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((s) => span / s <= 5)!;
  const ticks: number[] = [];
  for (let i = Math.floor(Math.min(min, 0) / step); i <= Math.ceil(Math.max(max, 0) / step); i++) {
    ticks.push(i * step);
  }
  return ticks;
}

// 250000000 → "$ 2,5 M"
export function formatMillions(amountMinor: number, currency = "COP"): string {
  if (amountMinor === 0) return "0";
  const millions = Math.abs(amountMinor) / minorFactor(currency) / 1e6;
  const n = millions.toLocaleString("es-CO", { maximumFractionDigits: 2 });
  return `${amountMinor < 0 ? "\u2212" : ""}${currency === "COP" ? "$\u00a0" : ""}${n}\u00a0M`;
}

// Convierte texto del usuario (mostrado) a unidades menores para enviar al backend.
// El backend re-valida; esto es solo una conversión de conveniencia.
export function toMinor(text: string, currency = "COP"): number | null {
  const cleaned = text.replace(/[^\d.,-]/g, "").trim();
  if (!cleaned) return null;
  let normalized = cleaned;
  const hasDot = cleaned.includes(".");
  const hasComma = cleaned.includes(",");
  if (hasDot && hasComma) {
    normalized =
      cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")
        ? cleaned.replace(/\./g, "").replace(",", ".")
        : cleaned.replace(/,/g, "");
  } else if (hasComma) {
    const parts = cleaned.split(",");
    normalized =
      parts.length === 2 && parts[1].length <= 2
        ? cleaned.replace(",", ".")
        : cleaned.replace(/,/g, "");
  } else if (hasDot) {
    const parts = cleaned.split(".");
    normalized = parts.length === 2 && parts[1].length <= 2 ? cleaned : cleaned.replace(/\./g, "");
  }
  const value = Number(normalized);
  if (!isFinite(value) || value <= 0) return null;
  return Math.round(value * minorFactor(currency));
}

export function currentYearMonth(): string {
  return todayIso().slice(0, 7);
}

export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate(),
  ).padStart(2, "0")}`;
}
