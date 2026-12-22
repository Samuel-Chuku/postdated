// The page's languages. English is the default and the source of every key.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { DECIMALS, usdc } from "@postdated/sdk";
import { en, type Messages } from "./en.ts";
import { amountWords } from "./words.ts";
import { UiTextProvider, type UiText } from "../ui/text.tsx";
import { es } from "./es.ts";
import { fr } from "./fr.ts";
import { pt } from "./pt.ts";
import { de } from "./de.ts";

export type Lang = "en" | "es" | "fr" | "pt" | "de";

export const LANGS: { code: Lang; name: string; locale: string }[] = [
  { code: "en", name: "English", locale: "en-US" },
  { code: "es", name: "Español", locale: "es-ES" },
  { code: "fr", name: "Français", locale: "fr-FR" },
  { code: "pt", name: "Português", locale: "pt-BR" },
  { code: "de", name: "Deutsch", locale: "de-DE" },
];

const DICTS: Record<Lang, Messages> = { en, es, fr, pt, de };
const KEY = "postdated.lang";

type Paths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];
export type Key = Paths<Messages>;
type Vars = Record<string, string | number>;

function lookup(dict: Messages, key: string): string | undefined {
  let node: unknown = dict;
  for (const part of key.split(".")) node = (node as Record<string, unknown> | undefined)?.[part];
  return typeof node === "string" ? node : undefined;
}

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && saved in DICTS) return saved as Lang;
  } catch {
    /* storage blocked */
  }
  return "en";
}

export interface I18n {
  lang: Lang;
  locale: string;
  setLang: (l: Lang) => void;
  t: (key: Key, vars?: Vars) => string;
  /** USDC units as "2,000.00" in this locale. */
  /** USDC units as text: at least `min` decimals, and at most `max` (cut, never rounded up). */
  money: (units: bigint, min?: number, max?: number) => string;
  /** A user-typed amount in this locale, as units; undefined if it doesn't parse. */
  parseMoney: (text: string) => bigint | undefined;
  /** "30 days" / "1 day", one decimal under 10. */
  days: (seconds: number, daySeconds: number) => string;
  /** Real seconds as "2 min 4 s". */
  duration: (seconds: number) => string;
  /** Ledger time as "12:08:36 UTC". */
  utc: (unix: number) => string;
  /** A plain number in this locale. */
  num: (n: number) => string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* ignore */
    }
  }, []);

  const value = useMemo<I18n>(() => {
    const dict = DICTS[lang];
    const locale = LANGS.find((l) => l.code === lang)!.locale;
    const t = (key: Key, vars?: Vars) => fill(lookup(dict, key) ?? lookup(en, key) ?? key, vars);
    const group = new Intl.NumberFormat(locale).formatToParts(11111).find((p) => p.type === "group")?.value ?? ",";
    const decimal = new Intl.NumberFormat(locale).formatToParts(1.1).find((p) => p.type === "decimal")?.value ?? ".";
    const num = (n: number) => new Intl.NumberFormat(locale).format(n);

    const money = (units: bigint, min = 2, max = DECIMALS) => {
      const neg = units < 0n;
      const abs = neg ? -units : units;
      const scale = 10n ** BigInt(DECIMALS);
      const whole = abs / scale;
      let frac = (abs % scale).toString().padStart(DECIMALS, "0").slice(0, Math.max(min, max)).replace(/0+$/, "");
      if (frac.length < min) frac = frac.padEnd(min, "0");
      const wholeText = new Intl.NumberFormat(locale).format(whole);
      return `${neg ? "−" : ""}${wholeText}${frac ? decimal + frac : ""}`;
    };

    const parseMoney = (text: string) => {
      let s = text.trim().replace(/[\s\u00a0\u202f']/g, "");
      if (!s || !/^[\d.,]+$/.test(s)) return undefined;
      // "2,000.50" and "2.000,50" both work: with both marks present the last one is the decimal.
      // With one mark: repeated, or the locale's group mark before exactly 3 digits, means grouping.
      const dot = s.lastIndexOf(".");
      const comma = s.lastIndexOf(",");
      if (dot >= 0 && comma >= 0) {
        const dec = dot > comma ? "." : ",";
        s = s.split(dec === "." ? "," : ".").join("").replace(dec, ".");
      } else if (dot >= 0 || comma >= 0) {
        const mark = dot >= 0 ? "." : ",";
        const count = s.split(mark).length - 1;
        const grouping = count > 1 || (mark === group && /^\d{1,3}[.,]\d{3}$/.test(s));
        s = grouping ? s.split(mark).join("") : s.replace(mark, ".");
      }
      try {
        return usdc(s);
      } catch {
        return undefined;
      }
    };

    const days = (seconds: number, daySeconds: number) => {
      const d = Math.max(0, seconds / daySeconds);
      const n = d >= 10 ? Math.floor(d) : Math.round(d * 10) / 10;
      return n === 1 ? t("units.day") : t("units.days", { n: num(n) });
    };

    const duration = (seconds: number) => {
      const s = Math.max(0, Math.round(seconds));
      const sec = t("units.s");
      if (s < 60) return `${s} ${sec}`;
      const m = Math.floor(s / 60);
      return s % 60 ? `${m} ${t("units.min")} ${s % 60} ${sec}` : `${m} ${t("units.min")}`;
    };

    const utc = (unix: number) =>
      new Date(unix * 1000).toLocaleTimeString("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", second: "2-digit" }) + " UTC";

    return { lang, locale, setLang, t, money, parseMoney, days, duration, utc, num };
  }, [lang, setLang]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = value.t("meta.title");
  }, [lang, value]);

  const ui = useMemo<UiText>(() => {
    const { t, lang: l } = value;
    const group = new Intl.NumberFormat(value.locale).formatToParts(11111).find((p) => p.type === "group")?.value ?? ",";
    const decimal = new Intl.NumberFormat(value.locale).formatToParts(1.1).find((p) => p.type === "decimal")?.value ?? ".";
    return {
      group,
      decimal,
      words: (units) => amountWords(units, l),
      cheque: {
        brand: t("cheque.brand"),
        network: t("cheque.network"),
        payTo: t("cheque.payTo"),
        memo: t("cheque.memo"),
        payOn: t("cheque.payOn"),
        demo: t("cheque.demo"),
        no: t("cheque.no"),
        to: (name) => t("cheque.to", { name }),
        due: (n) => t("cheque.due", { n }),
        day: (n) => t("cheque.day", { n }),
        soldStub: t("cheque.soldStub"),
        soldLine: t("cheque.soldLine"),
        aria: (v) => t("cheque.aria", v),
        draftNo: t("cheque.draftNo"),
        states: {
          draft: t("cheque.states.draft"),
          pending: t("cheque.states.pending"),
          locked: t("cheque.states.locked"),
          held: t("cheque.states.held"),
          paid: t("cheque.states.paid"),
          returned: t("cheque.states.returned"),
          specimen: t("cheque.states.specimen"),
        },
      },
      id: {
        copy: t("id.copy"),
        copied: t("id.copied"),
        opens: (kind, v) => t("id.opens", { kind: t(kind === "tx" ? "id.transaction" : kind === "account" ? "id.account" : "id.contract"), value: v }),
      },
    };
  }, [value]);

  return (
    <Ctx.Provider value={value}>
      <UiTextProvider value={ui}>{children}</UiTextProvider>
    </Ctx.Provider>
  );
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n outside I18nProvider");
  return v;
}
