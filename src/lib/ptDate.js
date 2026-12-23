// Dates en portugais pour l'accueil, sans date-fns (≈ 8 Ko compressés de moins au départ).
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** « 2026-09-21… » → { day, month: 'setembro', year } ; null si la date n'existe pas. */
export function ptDateParts(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return { day, month: MONTHS[month - 1], year };
}
