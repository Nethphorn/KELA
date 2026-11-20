// Number formatting/parsing in the style used by the KELA curriculum: "46 306", "3 456", "100 000".
import { khmerDigitsToWestern } from './khmer.js';

export function fmt(n) {
  const s = String(Math.trunc(Math.abs(n)));
  const grouped = s.length > 3 ? s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : s;
  return (n < 0 ? '−' : '') + grouped;
}

/** "46 306" / "៤៦ ៣០៦" -> 46306. Returns null unless the whole string is one grouped number. */
export function parseNumber(text) {
  const s = khmerDigitsToWestern(String(text)).trim();
  if (!/^\d{1,3}( \d{3})+$|^\d+$/.test(s.replace(/ /g, ' '))) return null;
  return Number(s.replace(/[\s ]/g, ''));
}

/** Normalised form used to compare option text: strips spaces, converts Khmer digits. */
export function normalizeOption(text) {
  return khmerDigitsToWestern(String(text)).replace(/[\s ]+/g, '').toLowerCase();
}

/** All integers found in a string (grouped numbers kept together). */
export function extractNumbers(text) {
  const s = khmerDigitsToWestern(String(text));
  const out = [];
  const re = /\d{1,3}(?: \d{3})+|\d+/g;
  let m;
  while ((m = re.exec(s))) out.push(Number(m[0].replace(/ /g, '')));
  return out;
}

export function digitsOf(n, width = 5) {
  const s = String(n).padStart(width, '0');
  return [...s].map(Number); // most significant first
}
