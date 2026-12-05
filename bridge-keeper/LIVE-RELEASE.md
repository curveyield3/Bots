# CurveYield bridge launch status

Live endpoint: https://bridge.curveyield.com/. The Worker exposes only the read-only public page, two static resources and its canonical configuration. Wallets retain sole authority over transaction approval and submission.

| Asset/feature | Status |
|---|---|
| CYD | Existing canonical Arbitrum One ↔ CurveYield route. Withdrawals still require a manual Arbitrum Outbox claim. |
| CYDx | CurveYield → Arbitrum One only, via the verified reverse gateway pair. Parent routing key is the external token, not the canonical vault address. Manual Outbox claim. The Arbitrum → CurveYield return is not exposed; the qualification fixture used an upfront CYD transfer into the inbox. Do not instruct a user to fund the inbox separately. |
| Yield-bearing assets | The four Arbitrum candidates WETH, USDC, USDT0 and WBTC have matched router paths and predicted child addresses but no deployed parent master-vault bytecode or child token bytecode in the finalized checks. The selector correctly omits them. |
| Assisted one-transaction flow | Not active for any route. Durable fee observations and historical cost reconciliation do not authorize execution, refund, or reimbursement. No new protocol fee, keeper signer, or transaction broadcasting was enabled. |

The vault-creation draft targets only the existing Arbitrum factory, creates no strategy allocations, and transfers no tokens. Arbitrum read-only dry calls from the configured Safe predicted the expected four vault addresses. After execution, independently verify every vault's asset, router, code and strategy configuration; the first user-signed deposit must be separately prepared, simulated and confirmed before the associated child token can appear. Wallet gas and the subsequent retryable budget are separate.

Worker active version be4d5bee-e548-4529-bee4-01698eb8f41b. Prior route-restoration version for rollback: 1a776f2b-4303-4d94-97de-35019bb9650d. No on-chain transaction was signed or broadcast by this work.
