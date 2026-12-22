import "./moneypath.css";

export interface MoneyPathText {
  title: string;
  payer: [string, string];
  cheque: [string, string];
  holder: [string, string];
  savers: [string, string];
  pool: [string, string];
  blend: [string, string];
  locks: string;
  paysOnDate: string;
  paysNow: string;
  deposit: string;
  idle: string;
  noAdmin: string;
}

const W = 1000;
const BOX_W = 220;
const BOX_H = 64;
const COLS = [16, (W - BOX_W) / 2, W - BOX_W - 16];
const ROWS = [16, 160];

function Box({ x, y, label, sub }: { x: number; y: number; label: string; sub: string }) {
  return (
    <g>
      <rect x={x + 0.5} y={y + 0.5} width={BOX_W} height={BOX_H} rx="2" className="pd-path__box" />
      <text x={x + BOX_W / 2} y={y + 28} className="pd-path__label">{label}</text>
      <text x={x + BOX_W / 2} y={y + 48} className="pd-path__sub">{sub}</text>
    </g>
  );
}

/** An open 6px chevron at (x, y) pointing along the angle `a` (radians). */
function Head({ x, y, a }: { x: number; y: number; a: number }) {
  const p = (da: number) => `${x - 6 * Math.cos(a + da)},${y - 6 * Math.sin(a + da)}`;
  return <path d={`M${p(0.6)} L${x},${y} L${p(-0.6)}`} className="pd-path__head" />;
}

function Arrow({ x1, y1, x2, y2, label, both, dashed, lx, ly, anchor }: { x1: number; y1: number; x2: number; y2: number; label: string; both?: boolean; dashed?: boolean; lx?: number; ly?: number; anchor?: "end" }) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} className={`pd-path__line${dashed ? " is-dashed" : ""}`} />
      <Head x={x2} y={y2} a={a} />
      {both && <Head x={x1} y={y1} a={a + Math.PI} />}
      <text x={lx ?? (x1 + x2) / 2} y={ly ?? (y1 + y2) / 2 - 8} className="pd-path__arrow" style={anchor ? { textAnchor: anchor } : undefined}>{label}</text>
    </g>
  );
}

/** Where the money goes: five boxes, five arrows. On a phone it is the same five arrows as a list. */
export function MoneyPath({ t }: { t: MoneyPathText }) {
  const [c0, c1, c2] = COLS as [number, number, number];
  const [r0, r1] = ROWS as [number, number];
  const mid0 = r0 + BOX_H / 2;
  const mid1 = r1 + BOX_H / 2;
  return (
    <figure className="pd-path">
      <svg className="pd-path__svg" viewBox={`0 0 ${W} 264`} role="img" aria-label={t.title}>
        <Box x={c0} y={r0} label={t.payer[0]} sub={t.payer[1]} />
        <Box x={c1} y={r0} label={t.cheque[0]} sub={t.cheque[1]} />
        <Box x={c2} y={r0} label={t.holder[0]} sub={t.holder[1]} />
        <Box x={c0} y={r1} label={t.savers[0]} sub={t.savers[1]} />
        <Box x={c1} y={r1} label={t.pool[0]} sub={t.pool[1]} />
        <Box x={c2} y={r1} label={t.blend[0]} sub={t.blend[1]} />
        <Arrow x1={c0 + BOX_W + 2} y1={mid0} x2={c1 - 2} y2={mid0} label={t.locks} />
        <Arrow x1={c1 + BOX_W + 2} y1={mid0} x2={c2 - 2} y2={mid0} label={t.paysOnDate} />
        <Arrow x1={c1 + BOX_W - 24} y1={r1 - 2} x2={c2 + 40} y2={r0 + BOX_H + 2} label={t.paysNow} lx={(c1 + BOX_W - 24 + c2 + 40) / 2 - 12} ly={(r1 + r0 + BOX_H) / 2 + 4} anchor="end" />
        <Arrow x1={c0 + BOX_W + 2} y1={mid1} x2={c1 - 2} y2={mid1} label={t.deposit} both />
        <Arrow x1={c1 + BOX_W + 2} y1={mid1 + 16} x2={c2 - 2} y2={mid1 + 16} label={t.idle} both dashed ly={r1 + BOX_H + 28} />
        <text x={c1 + BOX_W / 2} y={r0 + BOX_H + 22} className="pd-path__note">{t.noAdmin}</text>
      </svg>
      <ol className="pd-path__list">
        <li>{t.payer[0]} → {t.cheque[0]}: {t.locks}</li>
        <li>{t.cheque[0]} → {t.holder[0]}: {t.paysOnDate}</li>
        <li>{t.pool[0]} → {t.holder[0]}: {t.paysNow}</li>
        <li>{t.savers[0]} ↔ {t.pool[0]}: {t.deposit}</li>
        <li>{t.pool[0]} ↔ {t.blend[0]}: {t.idle}</li>
        <li>{t.cheque[0]}: {t.noAdmin}</li>
      </ol>
    </figure>
  );
}
