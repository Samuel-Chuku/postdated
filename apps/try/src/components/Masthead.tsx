import { useEffect, useId, useRef, useState } from "react";
import { LANGS, useI18n, type Lang } from "../i18n/index.tsx";
import { useTheme } from "../lib/hooks.ts";

/** The demo clock: a dial whose hand turns once per protocol day. */
function ClockDial({ now, daySeconds }: { now: number; daySeconds: number }) {
  const turn = ((now % daySeconds) / daySeconds) * 360;
  return (
    <svg className="dial" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" className="dial__face" />
      {Array.from({ length: 12 }, (_, i) => (
        <line key={i} x1="12" y1="3.2" x2="12" y2={i % 3 ? "4.4" : "5.4"} transform={`rotate(${i * 30} 12 12)`} className="dial__tick" />
      ))}
      <line x1="12" y1="12" x2="12" y2="5" className="dial__hand" transform={`rotate(${turn} 12 12)`} />
      <circle cx="12" cy="12" r="1.4" className="dial__pin" />
    </svg>
  );
}

function LangSwitch() {
  const { lang, setLang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const items = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    items.current[LANGS.findIndex((l) => l.code === lang)]?.focus();
    return () => document.removeEventListener("pointerdown", away);
  }, [open, lang]);

  const pick = (l: Lang) => {
    setLang(l);
    setOpen(false);
    root.current?.querySelector<HTMLButtonElement>(".lang__btn")?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) return;
    const i = items.current.findIndex((b) => b === document.activeElement);
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      root.current?.querySelector<HTMLButtonElement>(".lang__btn")?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = (i + (e.key === "ArrowDown" ? 1 : -1) + LANGS.length) % LANGS.length;
      items.current[next]?.focus();
    }
  };

  return (
    <div className="lang" ref={root} onKeyDown={onKey}>
      <button
        type="button"
        className="lang__btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`${t("mast.language")}: ${LANGS.find((l) => l.code === lang)!.name}`}
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="lang__globe">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z" />
        </svg>
        <span className="lang__code">{lang.toUpperCase()}</span>
        <svg viewBox="0 0 12 12" aria-hidden="true" className="lang__caret">
          <path d="M3 4.5 6 7.5 9 4.5" />
        </svg>
      </button>
      {open && (
        <div className="lang__menu" role="menu" id={menuId} aria-label={t("mast.language")}>
          {LANGS.map((l, i) => (
            <button
              key={l.code}
              ref={(el) => {
                items.current[i] = el;
              }}
              type="button"
              role="menuitemradio"
              aria-checked={l.code === lang}
              className="lang__item"
              lang={l.code}
              onClick={() => pick(l.code)}
            >
              <span className="lang__item-code">{l.code.toUpperCase()}</span>
              <span>{l.name}</span>
              {l.code === lang && (
                <svg viewBox="0 0 16 16" aria-hidden="true" className="lang__tick">
                  <path d="M3.5 8.5l3 3 6-7" />
                </svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ThemeSwitch() {
  const { t } = useI18n();
  const [theme, setTheme] = useTheme();
  return (
    <div className="themes" role="radiogroup" aria-label={t("mast.theme")}>
      <button type="button" role="radio" aria-checked={theme === "light"} className="themes__opt" onClick={() => setTheme("light")}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
        </svg>
        <span className="themes__label">{t("mast.light")}</span>
      </button>
      <button type="button" role="radio" aria-checked={theme === "dark"} className="themes__opt" onClick={() => setTheme("dark")}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
        </svg>
        <span className="themes__label">{t("mast.dark")}</span>
      </button>
    </div>
  );
}

export function Masthead({ now, synced, daySeconds }: { now: number; synced: boolean; daySeconds: number }) {
  const { t } = useI18n();
  return (
    <header className="mast">
      <a className="mast__mark" href="/" aria-label={t("mast.home")}>
        <svg viewBox="0 0 32 32" aria-hidden="true" className="mast__logo">
          <rect x="2" y="7" width="28" height="18" rx="3" />
          <path d="M7 19.5h9M7 15h5" />
          <circle cx="23" cy="15.5" r="3.6" />
        </svg>
        <span className="mast__word">Postdated</span>
      </a>
      <div className="mast__right">
        <span className="chip chip--net">
          <span className="chip__dot" aria-hidden="true" />
          {t("mast.testnet")}
        </span>
        <span className="chip chip--clock" title={t("mast.clockTitle")}>
          <ClockDial now={synced ? now : 0} daySeconds={daySeconds} />
          {t("mast.clock", { s: daySeconds })}
        </span>
        <LangSwitch />
        <ThemeSwitch />
      </div>
    </header>
  );
}
