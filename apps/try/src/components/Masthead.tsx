import { useEffect, useState } from "react";

type Theme = "light" | "dark";

function currentTheme(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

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

export function Masthead({ now, synced, daySeconds }: { now: number; synced: boolean; daySeconds: number }) {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]:not([media])')?.remove();
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = theme === "dark" ? "#121A20" : "#D5DDD3";
    document.head.appendChild(meta);
  }, [theme]);
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem("postdated.theme", next);
    } catch {
      /* ignore */
    }
  };
  return (
    <header className="mast">
      <a className="mast__mark" href="/" aria-label="Postdated, home">
        <span className="mast__word">Postdated</span>
      </a>
      <div className="mast__right">
        <span className="pill pill--net">
          <span className="pill__dot" aria-hidden="true" />
          Stellar testnet
        </span>
        <span className="pill pill--clock" title="Time on this page runs on a demo clock so a 30-day cheque falls due in two minutes.">
          <ClockDial now={synced ? now : 0} daySeconds={daySeconds} />
          Demo clock: 1 day = {daySeconds} s
        </span>
        <button type="button" className="theme" onClick={toggle} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="8.5" />
            <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" />
          </svg>
        </button>
      </div>
    </header>
  );
}
