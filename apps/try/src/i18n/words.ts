// The amount line on the cheque, written out in words in each language.
// "Two thousand and 00/100". Whole units in words, cents as a fraction, as cheques do.
import { amountInWords } from "../ui/words.ts";
import { toCents } from "../ui/money.ts";
import type { Lang } from "./index.tsx";

/** Rounded half up, exactly as the Figure beside the words shows it. */
function split(units: bigint): { whole: number; cents: string } {
  const { whole, cents } = toCents(units);
  return { whole: Number(whole), cents: cents.toString().padStart(2, "0") };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---- Spanish ---------------------------------------------------------------
const ES_UNITS = "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve".split(" ");
const ES_TENS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const ES_HUNDREDS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];
function es999(n: number, apocope: boolean): string {
  if (n === 100) return "cien";
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(ES_HUNDREDS[h]);
  if (r) {
    let w = r < 30 ? ES_UNITS[r] : ES_TENS[Math.floor(r / 10)] + (r % 10 ? ` y ${ES_UNITS[r % 10]}` : "");
    if (apocope) w = w.replace(/veintiuno$/, "veintiún").replace(/uno$/, "un");
    parts.push(w);
  }
  return parts.join(" ");
}
function esWords(n: number): string {
  if (n === 0) return "cero";
  const out: string[] = [];
  const m = Math.floor(n / 1e6);
  const k = Math.floor((n % 1e6) / 1000);
  const r = n % 1000;
  if (m) out.push(m === 1 ? "un millón" : `${es999(m, true)} millones`);
  if (k) out.push(k === 1 ? "mil" : `${es999(k, true)} mil`);
  if (r) out.push(es999(r, false));
  return out.join(" ");
}

// ---- French ----------------------------------------------------------------
const FR_UNITS = "zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize".split(" ");
const FR_TENS = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante"];
function fr99(n: number, tail: boolean): string {
  if (n <= 16) return FR_UNITS[n];
  if (n < 20) return `dix-${FR_UNITS[n - 10]}`;
  if (n < 70) {
    const t = Math.floor(n / 10);
    const u = n % 10;
    return FR_TENS[t] + (u === 0 ? "" : u === 1 ? " et un" : `-${FR_UNITS[u]}`);
  }
  if (n < 80) return n === 71 ? "soixante et onze" : `soixante-${fr99(n - 60, false)}`;
  if (n === 80) return tail ? "quatre-vingts" : "quatre-vingt";
  return `quatre-vingt-${fr99(n - 80, false)}`;
}
function fr999(n: number, tail: boolean): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(h === 1 ? "cent" : `${FR_UNITS[h]} cent${r === 0 && tail ? "s" : ""}`);
  if (r) parts.push(fr99(r, tail));
  return parts.join(" ");
}
function frWords(n: number): string {
  if (n === 0) return "zéro";
  const out: string[] = [];
  const m = Math.floor(n / 1e6);
  const k = Math.floor((n % 1e6) / 1000);
  const r = n % 1000;
  if (m) out.push(m === 1 ? "un million" : `${fr999(m, true)} millions`);
  if (k) out.push(k === 1 ? "mille" : `${fr999(k, false)} mille`);
  if (r) out.push(fr999(r, true));
  return out.join(" ");
}

// ---- Portuguese (Brazil) ---------------------------------------------------
const PT_UNITS = "zero um dois três quatro cinco seis sete oito nove dez onze doze treze catorze quinze dezesseis dezessete dezoito dezenove".split(" ");
const PT_TENS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const PT_HUNDREDS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
function pt999(n: number): string {
  if (n === 100) return "cem";
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(PT_HUNDREDS[h]);
  if (r) parts.push(r < 20 ? PT_UNITS[r] : PT_TENS[Math.floor(r / 10)] + (r % 10 ? ` e ${PT_UNITS[r % 10]}` : ""));
  return parts.join(" e ");
}
function ptWords(n: number): string {
  if (n === 0) return "zero";
  const groups: string[] = [];
  const m = Math.floor(n / 1e6);
  const k = Math.floor((n % 1e6) / 1000);
  const r = n % 1000;
  if (m) groups.push(m === 1 ? "um milhão" : `${pt999(m)} milhões`);
  if (k) groups.push(k === 1 ? "mil" : `${pt999(k)} mil`);
  if (r) groups.push(pt999(r));
  // "dois mil e quinhentos", but "dois mil quatrocentos e dez": "e" only before a round hundred or under 100.
  const last = groups.length > 1 && r && (r < 100 || r % 100 === 0) ? " e " : " ";
  return groups.length > 1 ? groups.slice(0, -1).join(" ") + last + groups[groups.length - 1] : groups[0];
}

// ---- German ----------------------------------------------------------------
const DE_UNITS = "null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn".split(" ");
const DE_TENS = ["", "", "zwanzig", "dreißig", "vierzig", "fünfzig", "sechzig", "siebzig", "achtzig", "neunzig"];
function de99(n: number, compound: boolean): string {
  if (n === 1) return compound ? "ein" : "eins";
  if (n < 20) return DE_UNITS[n];
  const u = n % 10;
  const t = DE_TENS[Math.floor(n / 10)];
  return u ? `${u === 1 ? "ein" : DE_UNITS[u]}und${t}` : t;
}
function de999(n: number, compound: boolean): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return (h ? `${h === 1 ? "ein" : DE_UNITS[h]}hundert` : "") + (r ? de99(r, compound) : "");
}
function deWords(n: number): string {
  if (n === 0) return "null";
  const out: string[] = [];
  const m = Math.floor(n / 1e6);
  const k = Math.floor((n % 1e6) / 1000);
  const r = n % 1000;
  if (m) out.push(m === 1 ? "eine Million" : `${de999(m, true)} Millionen`);
  const rest = (k ? `${de999(k, true)}tausend` : "") + (r ? de999(r, false) : "");
  if (rest) out.push(rest);
  return out.join(" ");
}

export function amountWords(units: bigint, lang: Lang): string {
  if (lang === "en") return amountInWords(units);
  const { whole, cents } = split(units);
  switch (lang) {
    case "es":
      return `${cap(esWords(whole))} con ${cents}/100 USDC`;
    case "fr":
      return `${cap(frWords(whole))} et ${cents}/100 USDC`;
    case "pt":
      return `${cap(ptWords(whole))} e ${cents}/100 USDC`;
    case "de":
      return `${cap(deWords(whole))} und ${cents}/100 USDC`;
  }
}
