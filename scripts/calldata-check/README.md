# Calldata check (mock wallet)

Checks that two builds of the app ask the wallet for exactly the same
transactions, and that those transactions match calldata encoded
independently from the contract ABIs. It also checks that mainnet sessions
only query mainnet contracts on mainnet RPC endpoints, and Sepolia sessions
only Sepolia contracts on Sepolia endpoints.

**Nothing is signed or sent.** The mock wallet (`mock-wallet.js`) records each
`eth_sendTransaction` request and rejects it. Reads go to public RPC endpoints.

## Run

```bash
npm ci
npm i --no-save playwright && npx playwright install chromium

# "before": e.g. the previous commit, built and started with `VERCEL=1 npx next build && VERCEL=1 npx next start -p 3100`
# "after":  the static build, e.g. `npx next build && npx wrangler pages dev out --port 8788`
node scripts/calldata-check/check.mjs --before http://localhost:3100 --after http://localhost:8788 \
  [--staker <account with stake> --staker-op <its operator>] \
  [--pending <account with pending unstake requests> --pending-op <its operator>] \
  [--switch-op <another operator> --switch-op-name <its name in the selector>]
```

- Stake (TON and WTON) and Update seigniorage always run. They use a DAO vault
  contract as the pretend account because it holds TON and WTON (wagmi
  simulates `approveAndCall` before asking the wallet).
- Unstake runs only with `--staker/--staker-op`.
- Restake and Withdraw run only with `--pending/--pending-op`. For Withdraw the
  check fakes a later block height so pending requests look withdrawable.

- Order-swapped scenarios (`stakeAmountThenWTON`, `stakeAmountThenTON`,
  `withdrawThenTON`, `withdrawThenWTON`, and `stakeWTONAfterSwitch` with
  `--switch-op`) press the buttons in a different order: amount before token,
  Withdraw before token, or switching operator first. Builds before the
  button-handler fix used stale values here, so for these only the "after"
  build must match the independent encoding; the "before" result is printed
  as `info`.

The exit code is non-zero if any check fails.
