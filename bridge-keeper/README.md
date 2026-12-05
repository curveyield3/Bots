# Assisted bridge keeper: dry-run admission policy

This package validates normalized evidence before a CurveYield-assisted destination transfer is considered for keeper service. It does not hold keys, sign, submit transactions, or modify any bridge contract. Direct canonical routes are unchanged.

Run: `node --test bridge-keeper/admission.test.mjs` (Node 20+, no external packages).

The policy accepts only an authenticated quote and a finalized source receipt containing exactly one eligible bridge message plus one matching successful fee call to the configured Safe in the same trace, with exact sender, asset, amount and destination recipient. A trusted, route-aware adapter must decode this evidence; JSON from a browser must not be trusted. A canonical destination proof, unspent check and read-only simulation are required. If trace/proof evidence is unavailable, no transfer is admitted.

This is not an active keeper. Remaining: canonical RPC adapters, trace capability and authenticated quote storage, durable checkpoint/lease and replay protection, GitHub Actions dry-run plumbing, review of route-specific gas caps/fee reconciliation, and separate approval for any signer and submission path.
