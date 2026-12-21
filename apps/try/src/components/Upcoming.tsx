export function Upcoming({ from, daySeconds, venueKind }: { from: number; daySeconds: number; venueKind: "mock" | "blend" }) {
  const next = [
    ["Cash it now", "The receiver sells the cheque to the pool and is paid in seconds, at about 7% a year off the face."],
    ["Let the clock run", `At the due date anyone can settle it, and the pool collects the full amount. On the demo clock a day is ${daySeconds} seconds.`],
    ["The saver withdraws", "The saver who funded the cash-out takes their USDC back with the discount as gain."],
    [
      "The guardian steps out of Blend",
      `A Blend pool goes on ice. The pool refuses to put money there, even for the guardian, and the cash comes out.${venueKind === "mock" ? " (Testnet uses a mock Blend pool for now.)" : ""}`,
    ],
    ["Withdraw to a bank", "The receiver cashes out through SDF's test anchor, as a bank transfer."],
  ];
  return (
    <ol className="upcoming" start={from} aria-label="Still to come">
      {next.map(([title, text], i) => (
        <li key={title} className="upcoming__item">
          <span className="upcoming__n" aria-hidden="true">{from + i}</span>
          <div>
            <h3>{title}</h3>
            <p>{text}</p>
          </div>
          <span className="upcoming__tag">coming up</span>
        </li>
      ))}
    </ol>
  );
}
