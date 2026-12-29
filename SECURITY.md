# Security

Postdated runs on Stellar testnet with test money only. It has not been audited. Don't use it with real funds.

## Reporting a problem

Please don't open a public issue. Report it privately through GitHub: on this repository's **Security** tab, choose **Report a vulnerability**. Say what you found, how to repeat it, and what someone could do with it. A cheque number or a transaction hash helps.

## In scope

- The cheque, pool, tap and batch contracts in [contracts/](contracts), at the addresses in [deployments/testnet.json](deployments/testnet.json)
- The SDK in [packages/sdk](packages/sdk)
- The services in [packages/services](packages/services): the Guardian agent, the keeper, the house bot and the public API
- The site in [apps/try](apps/try)

The most useful reports break a promise in the README's [What can't happen](README.md#what-cant-happen): cheque money taken or frozen, a cheque paid twice, or savers' money sent anywhere it shouldn't go.

## Out of scope

- Blend's contracts, Circle's USDC, SDF's test anchor and the wallets. Report those to their own teams.
- What the README already lists under [Honest limitations](README.md#honest-limitations), such as single testnet keys.
- Emptying the test tap, or flooding the site or the API with requests.
- Putting our Blend pool on ice from the site. That button is the demo.

## Supported version

Only the latest commit on `main`.
