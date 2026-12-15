/**
 * Polski kalendarz dni ustawowo wolnych od pracy (dla okna Opłaty Mocowej URE i stref taryfowych OSD).
 * Uwzględnia Wigilię (24.12) jako dzień ustawowo wolny od pracy w Polsce od 2025 r.
 */

const easterCache = new Map();

/**
 * Algorytm Meeusa/Jonesa/Butchera dla Niedzieli Wielkanocnej (kalendarz gregoriański).
 */
export function getEasterSunday(year) {
  if (easterCache.has(year)) return easterCache.get(year);
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = marzec, 4 = kwiecień
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  const res = { month, day };
  easterCache.set(year, res);
  return res;
}

const FIXED_HOLIDAYS_MM_DD = new Set([
  '01-01', // Nowy Rok
  '01-06', // Trzech Króli
  '05-01', // Święto Pracy
  '05-03', // Święto Konstytucji 3 Maja
  '08-15', // Wniebowzięcie NMP
  '11-01', // Wszystkich Świętych
  '11-11', // Narodowe Święto Niepodległości
  '12-24', // Wigilia Bożego Narodzenia (ustawowo wolna od 2025 r.)
  '12-25', // Pierwszy dzień Bożego Narodzenia
  '12-26'  // Drugi dzień Bożego Narodzenia
]);

const movableCache = new Map();

function getMovableHolidaysSet(year) {
  if (movableCache.has(year)) return movableCache.get(year);
  const { month, day } = getEasterSunday(year);
  const easterUtc = Date.UTC(year, month - 1, day);
  const offsets = [0, 1, 49, 60]; // Wielkanoc, Pon. Wielkanocny, Zielone Świątki, Boże Ciało
  const set = new Set();
  for (const off of offsets) {
    const dt = new Date(easterUtc + off * 86400000);
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    set.add(`${mm}-${dd}`);
  }
  movableCache.set(year, set);
  return set;
}

/**
 * Zwraca true, jeśli podana data (obiekt Date) jest polskim dniem ustawowo wolnym od pracy (świętem).
 */
export function isPolishPublicHoliday(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
  const year = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const key = `${mm}-${dd}`;
  if (key === '12-24' && year < 2025) return false;
  if (FIXED_HOLIDAYS_MM_DD.has(key)) return true;
  return getMovableHolidaysSet(year).has(key);
}

/**
 * Zwraca true dla dni roboczych (Pn–Pt) z wyłączeniem polskich świąt ustawowych.
 */
export function isPolishWorkday(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
  const dow = date.getDay();
  if (dow === 0 || dow === 6) return false;
  return !isPolishPublicHoliday(date);
}
