# Assisted bridge keeper: dry-run admission policy

This package validates normalized evidence before a CurveYield-assisted destination transfer is considered for keeper service. It does not hold keys, sign, submit transactions, or modify any bridge contract. Direct canonical routes are unchanged.

Run locally: `node --test bridge-keeper/admission.test.mjs bridge-keeper/orbit-readonly.test.mjs` (Node 20+, no external packages). Pull requests run the same checks using read-only GitHub permissions.

The policy accepts only an authenticated quote and a finalized source receipt containing exactly one eligible bridge message plus one matching successful fee call to the configured Safe in the same trace, with exact sender, asset, amount and destination recipient. A trusted, route-aware adapter must decode this evidence; JSON from a browser must not be trusted. A canonical destination proof, unspent check and read-only simulation are required. If trace/proof evidence is unavailable, no transfer is admitted.

This is not an active keeper. Remaining: canonical RPC adapters, trace capability and authenticated quote storage, durable checkpoint/lease and replay protection, GitHub Actions dry-run plumbing, review of route-specific gas caps/fee reconciliation, and separate approval for any signer and submission path.

## Read-only Orbit probes

- `node bridge-keeper/orbit-readonly.mjs 0` checks the canonical Arbitrum Outbox spent bit and latest confirmed assertion at a pinned finalized parent block. It cannot determine claimability by itself.
- `readNativeSourceReceipt(txHash)` normalizes only an exact native CYD withdrawal event with a successful canonical CurveYield receipt. A known mainnet deployment receipt was independently rejected as a non-withdrawal. A real paid withdrawal has not yet been observed in the scanned launch blocks; the positive decode path is covered by synthetic fixtures. Token gateway withdrawals are not yet admitted by this function.
- Source receipt verification does not establish fee payment, destination finality, or claimability. Normalized admission requires independent trace evidence and proof verification; no RPC capable of signing or broadcasting is available here.

### Receipt-bound fee evidence
The dry-run now requires fee evidence on the exact finalized source chain, transaction, and block. A proven source payment does **not** prove that the destination delivery cost is covered. Even when destination proof and the read-only simulation pass, admission remains pending until a separately verified delivery-cost adapter is available. No bridge execution or signer was added. Use `node --test bridge-keeper/*.test.mjs` for the offline suite.

`reconcileNativeDestinationCost(sourceHash, destinationHash)` is separate retrospective accounting, with synthetic test coverage. It accepts only a direct native CurveYield-to-Arbitrum Outbox execution whose finalized receipt, transaction inclusion, calldata, and event match the source message. It reports the historical ETH charge and payer, never admission, reimbursement, or a future quote. Aggregated and indirect paths remain unverified, and assisted admission is unchanged. No real transfer or signer was used to qualify this adapter.

### Authenticated quote envelope (offline)

The new synthetic quote envelope binds route/revision, both chains, gateway, Safe, sender, recipient, exact asset/quantity, protocol/automation fee split and total, random quote identifier supplied by the caller, and a short issuance window. Canonical serialization and a server-side keyed MAC protect every field. Verification uses the trusted route registry and the canonical source inclusion timestamp rather than the time an Arbitrum challenge window clears. Key rotation is exercised with synthetic keys only.

The helper does not persist quotes, enforce unique consumption, price USD, price destination gas, prove a fee payment, enable a route, sign a chain transaction, reimburse a keeper, or authorize execution. Before wiring it to admission, require a persisted unique quote and separately authenticated RPC evidence. All referenced values in these tests are intentionally synthetic.
