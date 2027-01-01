# Postdated protocol spec

Source of truth for the contracts. Amounts are i128 in the asset's 7 decimals; times are ledger timestamps in seconds. `DAY = DAY_SECONDS` (4 on testnet, 86400 on mainnet), `YEAR = 365 × DAY`.

## Contracts

| Contract | Owns | Admin |
|---|---|---|
| `cheque` | Every cheque and the USDC locked for it | None. No pause, no upgrade. |
| `pool` | Savers' shares, the pool's cash, its cheques and its Blend position | Admin can change rate, fee, guardian and pause; cannot move cash anywhere except the fixed venue |
| `tap` | The test-USDC stash given to new try-page accounts | Admin can change the daily cap |
| `batch` | Nothing: it only calls `cheque.write` for a list | None. No pause, no upgrade. |
| `tab` | Each open tab's USDC, until its service collects it or the rest goes back | None. No pause, no upgrade. |
| `mock_venue` | Used in tests always, and on testnet only if a real Blend pool can't be made active. `__constructor(admin, asset)`, `set_status(status)`, and the Blend v2 calls the pool uses (`submit` with Supply/Withdraw requests, `get_positions`, `get_config`, `get_reserve`) with the same types. `b_rate` stays 1e12. Labelled as a mock everywhere it's deployed | Admin sets status |

## Cheque

```
struct Cheque { id: u64, payer: Address, holder: Address, amount: i128, due: u64, status: Status, memo: String }
enum Status { Open = 0, Settled = 1, Released = 2 }
```

| Function | Who | Rules |
|---|---|---|
| `__constructor(asset, day_seconds, min_lead_days, max_term_days)` | deployer | Testnet: 1 day lead, 180 days max term |
| `write(payer, to, amount, due, memo) -> u64` | payer signs | `amount > 0`; `now + min_lead ≤ due ≤ now + max_term`; `to` is not the cheque contract; moves exactly `amount` from payer to contract; ids start at 1 and increase by 1 |
| `get(id) -> Cheque` | anyone | `NotFound` if unknown |
| `transfer(id, from, to)` | holder signs | Open and `now < due`; `from` is the holder; `to` is not the cheque contract |
| `settle(id)` | anyone | Open and `now ≥ due`; pays `amount` to the current holder; status Settled |
| `release(id, holder)` | holder signs | Open and `now < due`; returns `amount` to the payer; status Released |

There is no cancel. A payer calling `release` gets `NotHolder`.

Errors (`ChequeError`): 1 `InvalidAmount`, 2 `DueTooSoon`, 3 `DueTooFar`, 4 `NotFound`, 5 `NotHolder`, 6 `NotOpen`, 7 `NotDue`, 8 `PastDue`, 9 `InvalidRecipient`.

Events: `written(id; payer, holder, amount, due)`, `transferred(id; from, to)`, `settled(id; holder, amount)`, `released(id; holder, payer, amount)`.

Invariant: the contract's asset balance equals the sum of `amount` over Open cheques.

## Pool

Constructor: `__constructor(admin, init: PoolInit)` where `PoolInit { asset, cheque, venue, treasury, guardian, day_seconds, rate_bps = 700, fee_bps = 1000, min_lead_days = 1, max_cheque = 10_000 USDC, max_venue_bps = 5000 }` (a struct, to keep the argument count small). `asset`, `cheque` and `venue` are immutable.

### Pricing
For a cheque of face `F` with `s = due − now` seconds left:

```
price = floor(F × YEAR × 10000 / (YEAR × 10000 + rate_bps × s))
fee   = floor((F − price) × fee_bps / 10000)
```

The holder receives `price`; the treasury receives `fee`; the pool's cost for the cheque is `price + fee`, so the fee comes out of the savers' discount, not the holder's payout. Test vector: F = 2,000 USDC, 30 days, 7%: price = 1,988.5589757 to the holder, fee = 1.1441024 to the treasury, cost 1,989.7030781, savers' gain at settlement 10.2969219. The result is identical at `DAY_SECONDS` 4 and 86400. Rounding always favours the pool.

### Valuation (no unbounded loops)
For each held cheque `i`: cost `c_i`, start `t_i`, due `d_i`, face `F_i`, accrual rate `r_i = (F_i − c_i) × 1e9 / (d_i − t_i)`.

The pool keeps three running sums over held, unsettled cheques: `C = Σ c_i`, `R = Σ r_i`, `K = Σ r_i × t_i`.

```
accrued(now) = (R × now − K) / 1e9
value(now)   = cash + venue_value + C + accrued(now)
share_price  = value / total_shares
```

Before any `deposit`, `withdraw` or `cash_now`, the pool settles up to 5 overdue held cheques (oldest due first, from a due-ordered queue), so accrual never runs past `d_i` for more than a few cheques. On settle it removes the cheque's terms from `C`, `R` and `K` and adds `F_i` to cash.

### Functions

| Function | Who | Rules |
|---|---|---|
| `deposit(saver, amount) -> shares` | saver signs | Not paused; first deposit mints shares 1:1; later at `share_price` (round down) |
| `withdraw(saver, shares) -> amount` | saver signs | Works while paused; pays from cash, then unparks from the venue if needed; `InsufficientLiquidity` if still short |
| `quote(id) -> Quote { price, fee, face, due }` | anyone | Read-only |
| `cash_now(holder, id, min_out) -> i128` | holder signs | Not paused; cheque Open, same asset, `due − now ≥ min_lead`; `F ≤ max_cheque`; `price ≥ min_out`; pool has `price + fee` in cash (unparking if needed); calls `cheque.transfer(id, holder, pool)`; pays `price` to the holder and `fee` to the treasury; returns `price` |
| `settle_due(max) -> u32` | anyone | Settles up to `max` (≤ 20) overdue held cheques |
| `park(caller, amount)` | caller signs; must be the guardian (`NotGuardian`) | Venue status is 0 or 1, else `VenueNotActive`; venue value after parking ≤ `max_venue_bps` of value |
| `unpark(caller, amount)` | caller signs; the guardian any time, anyone when the venue status is not 0 or 1 | When the venue is active and the caller isn't the guardian: `VenueHealthy` |
| `set_rate`, `set_fee`, `set_guardian`, `set_paused` | admin | Rate ≤ 2500 bps; fee ≤ 2000 bps; changes affect new cash-outs only |

Errors (`PoolError`): 1 `InvalidAmount`, 2 `ChequeNotOpen`, 3 `TooCloseToDue`, 4 `ChequeTooLarge`, 5 `BelowMinOut`, 6 `InsufficientLiquidity`, 7 `NotGuardian`, 8 `VenueNotActive`, 9 `VenueCapExceeded`, 10 `VenueHealthy`, 11 `InsufficientShares`, 12 `Paused`, 13 `WrongAsset`, 14 `NotAdmin`, 15 `ParamOutOfRange`, 16 `NotHolder` (checked before the cheque transfer, so the pool reports it itself).

Events: `deposited(saver; amount, shares)`, `withdrawn(saver; shares, amount)`, `cashed(id; holder, price, fee)`, `settled(id; face)`, `parked(amount)`, `unparked(amount, by_guardian)`, `param_set(name; value)`.

Invariants:
1. Pool cash + venue value + cost of held cheques never falls below what it has paid out minus what it has received (no value leaves except to the holder, the treasury, the venue or a withdrawing saver).
2. Shares are only minted against deposits and burned against withdrawals.
3. The pool never holds a cheque it didn't pay for.

## Tap
`__constructor(admin, asset, grant, daily_cap)`. `claim(to)`: `to` signs; once per address (`AlreadyClaimed`); pays `grant` (testnet: 2,500 USDC, or whatever the stash allows, set at deploy); a daily cap across all claims, counted per UTC day of 86,400 real seconds (`DailyCapReached`); `Empty` when the stash is short.

Errors (`TapError`): 1 `AlreadyClaimed`, 2 `Empty`, 3 `DailyCapReached`, 4 `NotAdmin`.

Fallback asset `tusd`, only if the day-1 spike fails: a classic asset issued by our own account whose SAC admin is the tap, so `claim` mints. Everything else is unchanged.

## Batch
Pays a team: one signature writes a list of cheques. `__constructor(cheque)`, fixed for life. It holds no USDC; each cheque's money goes from the payer to the cheque contract inside `cheque.write`.

`struct Payment { to: Address, amount: i128, due: u64, memo: String }`

| Function | Who | Rules |
|---|---|---|
| `write_all(payer, payments, total) -> Vec<u64>` | payer signs | Every limit below holds, `total` is the sum of the amounts, no payment is to the batch contract; then one `cheque.write` per payment, ids in the same order. All or nothing: any refusal undoes every cheque |
| `limits() -> Limits` | anyone | The four limits |
| `cheque() -> Address` | anyone | The cheque contract |

Limits, compiled in, so nobody can raise them: 1 to 20 payments a call; each more than 0 and at most 10,000 USDC (the largest the pool buys); at most 50,000 USDC a call; memos of at most 256 bytes. They bound one call, not a payer: the cheque contract stays open to everyone, and a payer can call again.

Errors (`BatchError`): 1 `NoPayments`, 2 `TooManyPayments`, 3 `InvalidAmount`, 4 `PaymentTooLarge`, 5 `TotalTooLarge`, 6 `TotalMismatch`, 7 `MemoTooLong`, 8 `InvalidRecipient`, 9 `DueTooSoon`, 10 `DueTooFar`, 11 `WriteFailed` (the cheque contract or USDC refused for another reason, such as too little money).

Events: none of its own; each cheque emits `written`.

## Tab
For payments too small for a cheque each, such as 0.01 USDC a request. The payer locks an amount for one service in one transaction. For each request it signs a new running total, off chain and with no fee. The service sends the last one when it wants its money, and the rest goes back. This is a one-way payment channel, a known idea; only an allowance opens one from the SDK. `__constructor(asset, notice)`, fixed for life. No admin, pause or upgrade.

`struct Tab { id: u64, payer: Address, key: BytesN<32>, to: Address, amount: i128, taken: i128, leaves: u64, closed: bool, memo: String }`, `struct Signed { total: i128, signature: BytesN<64> }`

| Function | Who | Rules |
|---|---|---|
| `open(payer, key, to, amount, memo) -> u64` | payer signs | `amount > 0`; `to` is neither the payer nor this contract; moves exactly `amount` from the payer; `key` signs the totals; ids start at 1 and increase by 1 |
| `collect(id, last) -> i128` | anyone | Not closed; `taken ≤ last.total ≤ amount`; `last.signature` is `key`'s over `message(id, last.total)`; pays the service `last.total - taken` and returns it, so the same total twice pays nothing |
| `close(id, last) -> i128` | service signs, or anyone once `leaves` has passed | Not closed; `last` is optional and follows `collect`'s rules; pays the service what that adds, pays the payer the rest and returns the rest |
| `leave(id) -> u64` | payer signs | Not closed; sets `leaves` to `now + notice` the first time, and returns it. The service can still collect until someone closes the tab |
| `get(id)`, `message(id, total)`, `notice()`, `asset()` | anyone | `message` is the XDR of a map of `contract`, `kind` (`tab_total`), `network`, `tab` and `total`, so a signature is good for one total of one tab of one contract on one network |

`notice` is real time: 120 seconds on testnet so it can be watched, a day on mainnet. A service that is away for all of it can lose what it hasn't collected, so it should collect when a tab starts leaving and take no more payments on it.

Errors (`TabError`): 1 `NotFound`, 2 `InvalidAmount`, 3 `InvalidRecipient`, 4 `InvalidTotal`, 5 `Closed`. A wrong signature fails the whole call without one of these.

Events: `opened`, `collected`, `leaving`, `closed`.

## Allowance
Lets an agent, such as a program that hires and pays others, write cheques and open tabs within limits its owner set. `__constructor(cheque, tabs)`, fixed for life, with the asset both contracts share. No admin, pause or upgrade. The agent's key can only write cheques, open and leave tabs, and ask for more: it can't withdraw, raise a limit or reopen an allowance. Alone it writes one cheque or opens one tab an hour; for more, or for several people at once, it sends its owner a list, and nothing moves until the owner approves it in their own wallet.

`struct Allowance { owner: Address, agent: Address, per_cheque: i128, per_day: i128, expires: u64, balance: i128, closed: bool, recent: Vec<Spend>, tabs: Vec<u64> }`, `struct Spend { at: u64, amount: i128, to: Address }`, `struct Payment { to: Address, amount: i128, term: u64, memo: String, tab: Option<BytesN<32>> }`, `struct Request { id: u64, at: u64, payments: Vec<Payment>, total: i128, answer: Answer, written: Vec<u64> }`, `enum Answer { Waiting = 0, Approved = 1, Declined = 2 }`

| Function | Who | Rules |
|---|---|---|
| `open(owner, agent, per_cheque, per_day, expires, amount) -> u64` | owner signs | `0 < per_cheque ≤ per_day`; every limit below holds; `now < expires`; the agent is neither the owner nor this contract; takes `amount` from the owner; returns the allowance id |
| `top_up(id, amount)` | owner signs | Not closed or expired; the balance stays within the limit |
| `write(id, to, amount, due, memo) -> u64` | agent signs | Not closed; `now < expires`; `0 < amount ≤ per_cheque`; at most `per_day` and 20 cheques in any 24 hours, this one included; `amount ≤ balance`; `to` isn't this contract; no other cheque from this allowance in the last hour, and `to` gets at most `per_cheque` in 24 hours, this one included, or `NeedsApproval`; then one `cheque.write` with this contract as the payer; returns the cheque id |
| `open_tab(id, key, to, amount, memo) -> u64` | agent signs | `write`'s rules, counting the tab as a cheque for its whole amount; at most 5 tabs open in this allowance; then one `tab.open` with this contract as the payer; returns the tab id |
| `end_tab(tab, last) -> i128` | service signs, or anyone once the tab's `leaves` has passed or it is closed | The tab was opened here and hasn't ended; closes it with `last` unless it is closed already; puts the rest back in the allowance, or sends it to the owner if that is closed; returns the rest. It frees no room in the 24-hour limits |
| `leave_tab(who, tab) -> u64` | agent or owner signs | The tab was opened here and hasn't ended; starts its waiting period |
| `request(id, payments) -> u64` | agent signs | 1 to 20 payments, each a cheque or, with `tab` set to its key, a tab; each within `write`'s rules for one cheque and together within the day's, the balance's and the 20 cheques' limits; moves no money; replaces a request still waiting; returns the request's number, never used again |
| `approve(id, request, total) -> Vec<u64>` | owner signs | `request` is this allowance's last one, still waiting and less than 7 days old; `total` is its sum; every limit is checked again; writes every cheque, each due `term` seconds from now, and opens every tab, or none; returns their ids |
| `decline(id, request)` | owner signs | `request` is still waiting; it can't be approved any more |
| `close(id) -> i128` | owner signs | Not closed, also after `expires`; ends the allowance for good, declines a waiting request and pays the owner what is left. Cheques already written stay written. Every open tab starts its waiting period |
| `reclaim(cheque) -> i128` | anyone | The cheque was written here and its holder released it; pays its amount to the owner, once. It doesn't go back to the agent |
| `get(id)`, `last_request(id)`, `available(id)`, `limits()`, `cheque()`, `tabs()` | anyone | `available` is the largest cheque the limits leave room for now, alone or approved |

Limits, compiled in, so nobody can raise them: at most 10,000 USDC a cheque, 50,000 in any 24 hours, 50,000 held in one allowance, 20 cheques in any 24 hours, 5 open tabs, 90 days, memos of 256 bytes. The owner picks lower ones. The 24 hours slide, and they and `expires` are real time even where `DAY_SECONDS` is shorter, because they guard a key. They bound one allowance, not an owner, who can open several. An approval never goes past a limit: only a new allowance raises one.

A stolen agent key can write cheques to anyone and open a tab for anyone, itself included. The most it can lock away is the allowance's balance, one cheque or tab an hour and no faster than `per_day`, until the owner closes it. A request it sends does nothing without the owner's signature, which names one request and its total, so a list swapped in later can't be approved in its place.

Errors (`AllowanceError`): 1 `NotFound`, 2 `InvalidAmount`, 3 `InvalidLimit`, 4 `InvalidExpiry`, 5 `InvalidAgent`, 6 `BalanceTooLarge`, 7 `Closed`, 8 `Expired`, 9 `OverChequeLimit`, 10 `OverDayLimit`, 11 `TooManyCheques`, 12 `NotEnoughLeft`, 13 `MemoTooLong`, 14 `InvalidRecipient`, 15 `DueTooSoon`, 16 `DueTooFar`, 17 `WriteFailed`, 18 `NotReturned`, 19 `NeedsApproval`, 20 `NoPayments`, 21 `NoRequest`, 22 `RequestExpired`, 23 `TotalMismatch`, 24 `TooManyTabs`, 25 `TabFailed` (the tab contract refused, for example a wrong total or signature).

Events: `opened`, `topped_up`, `agent_wrote`, `tab_opened`, `tab_ended`, `requested`, `approved`, `declined`, `closed`, `reclaimed`. An approved list emits `agent_wrote` for each cheque and `tab_opened` for each tab, then `approved`.

## Guardian agent and keeper (services)
- **Keeper:** every 10 s, follows the cheque contract's events. 60 s after a due date it calls `cheque.settle(id)`, or `pool.settle_due(5)` when the pool holds the cheque; the minute leaves people time to settle it themselves. At most 5 sends a pass and 6 tries a cheque, further apart each time. The idempotency key is the cheque id; a second settle fails with `NotOpen` and isn't retried. It sends from its own account, derived from the house key, and has no special right.
- **Guardian agent:** every ledger (about 5 s), reads the venue's status and the pool's reserve utilisation. It unparks everything if the status leaves 0 or 1, or if utilisation exceeds 95% for 3 reads in a row. If the parked share is over `max_venue_bps`, which withdrawals can cause, it unparks the excess in whole USDC. It parks spare cash above a 20% cash buffer when the venue is active. Each action is logged with its reason and transaction hash on `/api/guardian`.
- **House bot:** every 10 minutes, writes two 100 USDC cheques between two house accounts at the longest term that fits (178 days, about 12 minutes on testnet), keeps one Locked and cashes the other now, and settles the house's overdue cheques and up to 5 of the pool's. So the landing page always has a Locked, a Held-by-pool and a settled cheque to show. The idempotency key is the 10-minute window, checked against the chain. The second house account is derived from the house key.
- **Demo admin:** `POST /api/demo/venue-status` sets the testnet Blend pool's status (on ice or back to active) for the try page. Rate-limited to 1 per 30 s per IP; it holds the only admin key, in the container's environment.

## Prototype mode
Skipped: capacity planning, load balancing, scaling. Kept: deterministic idempotency on every send, timeouts on every external call (RPC 10 s, anchor 15 s, Horizon 10 s), no secrets in the repo, input validation on the demo admin API, and every on-chain rule below.

## On-chain questions (Tier 3)
- **Roles:** the cheque contract has none. The pool admin sets parameters within bounds and pauses; the guardian parks and unparks. The tap admin sets the cap. All are single keys on testnet.
- **Funds flow:** USDC enters the cheque contract only through `write` (called directly, by `batch` or by `allowance`) and leaves only through `settle` (to the holder) or `release` (to the payer). It enters the pool through `deposit`, `settle` and `unpark`, and leaves through `withdraw`, `cash_now` (holder and treasury) and `park` (fixed venue only). It enters the tab contract only through `open`, and leaves only to the service, up to a total the payer's key signed, or back to the payer.
- **State machine:** Open → Settled, or Open → Released. Nothing leaves Settled or Released. A tab: Open → Leaving → Closed, or Open → Closed.
- **External calls:** effects before transfers in every function; Soroban has no reentrancy into the same contract, and tests prove a re-entering token can't double-pay.
- **Replay:** ids are unique and monotonic, and status gates every money move. A tab's signature names its network, contract, tab and running total, so it can't be used elsewhere or pay twice.
- **Upgrades:** the cheque, tab and allowance contracts are immutable. The pool and tap are redeployed rather than upgraded on testnet.
- **Emergency:** the pool pauses deposits and cash-outs; withdrawals and unpark stay open.
- **Off-chain:** RPC timeouts with a fallback provider; act only on confirmed transactions; the services' keys live only in container env.
- **Deployment:** testnet only, through `just deploy testnet`, with every id recorded in `deployments/testnet.json`. Tests are not an audit; one is needed before any real funds.
