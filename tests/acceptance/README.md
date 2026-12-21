# Acceptance tests

Approved by the maintainer. They fix the interface in `spec/postdated.md` and the promises the try page makes. Change the contracts to pass them, never the assertions.

One exception: if a test fails to compile because of a test-harness detail in soroban-sdk 30 (for example how auth mocking is switched off), fix only that harness call, leave the assertion as it is, and say so in the commit message.

| File | Test | Attack or promise it guards |
|---|---|---|
| cheque.rs | write_locks_the_exact_amount_and_numbers_cheques_from_one | Under-locking; id reuse |
| cheque.rs | write_is_authorised_by_the_payer | Writing a cheque from someone else's money |
| cheque.rs | write_refuses_bad_amounts_and_dates | Zero or negative cheques; instant or decade-long dates; cheques to the contract itself |
| cheque.rs | payer_cannot_cancel_a_cheque | **Try-page refusal 1:** the payer takes the money back |
| cheque.rs | only_the_holder_can_transfer | Stealing a cheque; the old holder reselling it |
| cheque.rs | settle_before_due_is_refused | Early withdrawal |
| cheque.rs | settle_pays_the_current_holder_exactly_once | Double payment; paying the original receiver after a sale |
| cheque.rs | holder_release_returns_money_to_the_payer_and_ends_the_cheque | Released money paid out again |
| cheque.rs | transfer_and_release_after_due_are_refused | Moving a cheque once it's payable |
| cheque.rs | unknown_cheque_is_not_found | Phantom ids |
| cheque.rs | balance_equals_open_cheques_over_random_actions | Any sequence that leaks or creates money (300 random steps) |
| pool.rs | quote_matches_the_spec_test_vector | Pricing drift from the spec |
| pool.rs | cash_now_pays_the_holder_the_price_and_the_treasury_the_fee | Wrong split; the pool not taking the cheque |
| pool.rs | only_the_holder_can_cash_a_cheque | Selling someone else's cheque |
| pool.rs | cash_now_respects_min_out | Rate changed between quote and tap |
| pool.rs | cash_now_refuses_a_cheque_too_close_to_its_date | Buying a cheque that is effectively due |
| pool.rs | cash_now_refuses_when_the_pool_cannot_pay | Paying from money the pool doesn't have |
| pool.rs | cash_now_refuses_a_cheque_above_the_size_limit | Concentration in one cheque |
| pool.rs | settled_cheque_pays_savers_the_discount_less_fee | Savers' gain lost or miscounted |
| pool.rs | late_depositor_does_not_capture_earlier_accrual | Depositing just before a settle to steal the gain |
| pool.rs | deposit_then_withdraw_with_no_activity_returns_the_same_amount | Rounding leaks; withdrawing shares you don't own |
| pool.rs | parking_in_a_venue_that_is_on_ice_is_refused | **Try-page refusal 2:** depositing into an unsafe Blend pool |
| pool.rs | only_the_guardian_parks | Anyone moving pool cash into the venue |
| pool.rs | parking_is_capped_at_the_venue_share | All the pool's cash exposed to Blend |
| pool.rs | anyone_can_pull_cash_out_of_an_unhealthy_venue_but_not_a_healthy_one | Funds stuck if the guardian is down; griefing a healthy position |
| pool.rs | withdraw_pulls_from_the_venue_when_cash_is_short | Savers locked out while cash is parked |
| pool.rs | pause_stops_deposits_and_cash_outs_but_never_withdrawals | A pause that traps savers |
| pool.rs | a_rate_change_does_not_touch_cheques_already_bought | Admin changing past deals |
| pool.rs | parameters_stay_inside_their_bounds | Admin setting an abusive rate or fee |
| pool.rs | admin_actions_need_the_admin | Unauthorised parameter changes |
| tap.rs | each_account_claims_once | One account draining the tap |
| tap.rs | the_daily_cap_resets_the_next_day | Many accounts draining it in a day |

## What Claude Code adds on top

Postdated aims for at least 300 contract tests, each named for the attack it refuses:
- For every function: a valid call, then the same call changed one thing at a time (one unit short, wrong signer, wrong id, one second early or late, a different asset). Each change must fail with the error the spec names.
- `cargo mutants` on the contracts: every surviving mutant gets a test, or a written reason in `docs/mutants.md`.
- A pool invariant run like `balance_equals_open_cheques_over_random_actions`: random deposits, cash-outs, settles, parks, unparks and withdrawals. Total paid out plus held never exceeds total paid in plus discounts earned, and share value never drops except through the venue.
- The TypeScript SDK's quote must equal the contract's for 1,000 random cheques. The Rust tests write the vectors to `packages/sdk/test/vectors.json`, and the SDK test reads them.
