// Dry-run admission policy. No network calls, signers, or transaction submission.
const address = /^0x[0-9a-f]{40}$/i;
const hash = /^0x[0-9a-f]{64}$/i;
const qty = /^(0|[1-9][0-9]*)$/;
const same = (a,b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();
const reject = reason => ({status:"ineligible",reason});
const pending = reason => ({status:"pending",reason});
const validAddress = a => address.test(a) && !/^0x0{40}$/.test(a);
const amount = value => typeof value === "string" && qty.test(value) ? BigInt(value) : null;

/**
 * Inputs must be independently decoded by a trusted adapter from pinned RPC receipts,
 * finalized headers, and successful calls in the same canonical transaction trace.
 * Never take normalized records or a claimed trace from the user or browser.
 */
export function assess({route, quote, source, destination, settledIds = new Set()}) {
  if (!route?.enabled || !route.id || !Number.isSafeInteger(route.sourceChainId) || !Number.isSafeInteger(route.destinationChainId) || route.sourceChainId === route.destinationChainId || !validAddress(route.sourceGateway) || !validAddress(route.safe) || !validAddress(route.outbox)) return reject("route-disabled-or-invalid");
  if (!quote || quote.authenticated !== true || quote.routeId !== route.id || quote.sourceChainId !== route.sourceChainId || quote.destinationChainId !== route.destinationChainId || !validAddress(quote.recipient) || !validAddress(quote.sender) || !Number.isSafeInteger(quote.expiresAt) || (amount(quote.feeWei) ?? 0n) <= 0n || amount(route.maxFeeWei) === null || amount(quote.feeWei) > amount(route.maxFeeWei)) return reject("invalid-quote");
  if (!source || source.chainId !== route.sourceChainId || !hash.test(source.txHash) || !hash.test(source.blockHash) || source.success !== true) return reject("invalid-source-receipt");
  if (source.finalized !== true) return pending("waiting-for-source-finality");
  if (!Number.isSafeInteger(source.blockTimestamp) || source.blockTimestamp > quote.expiresAt) return reject("quote-expired-at-inclusion");
  if (source.eligibleMessageCount !== 1) return reject("expected-one-bridge-message");
  const m = source.message;
  if (!m || !same(m.txHash,source.txHash) || !same(m.gateway,route.sourceGateway) || !same(m.sender,quote.sender) || !same(m.recipient,quote.recipient) || m.destinationChainId !== route.destinationChainId || !hash.test(m.messageHash) || !Number.isSafeInteger(m.logIndex) || m.logIndex < 0 || amount(m.amount) === null || m.amount !== quote.amount || !same(m.asset,quote.asset)) return reject("message-mismatch");
  const evidence = source.feeEvidence;
  if (!evidence || evidence.status !== "read_only_evidence" || !Array.isArray(evidence.feeTransfers)) return pending("canonical-fee-trace-unavailable");
  if (evidence.chainId !== source.chainId || !same(evidence.txHash,source.txHash) || !same(evidence.blockHash,source.blockHash)) return reject("fee-evidence-receipt-mismatch");
  if (evidence.feeTransfers.some(t => !t || typeof t !== "object" || Array.isArray(t))) return reject("malformed-fee-evidence");
  const fee = evidence.feeTransfers.filter(t => t.success === true && same(t.txHash,source.txHash) && same(t.from,quote.sender) && same(t.to,route.safe) && t.data === "0x" && amount(t.value) !== null && amount(t.value) === amount(quote.feeWei));
  if (fee.length !== 1) return reject("fee-not-uniquely-bound");
  const id = [route.sourceChainId,source.txHash.toLowerCase(),m.logIndex].join(":");
  const paidFee = {chainId:source.chainId,txHash:source.txHash,blockHash:source.blockHash,logIndex:m.logIndex,messageHash:m.messageHash,payer:fee[0].from,payee:fee[0].to,nativeWei:fee[0].value};
  const awaiting = reason => ({...pending(reason),id,paidFee});
  if (settledIds.has(id)) return {status:"already-settled",id};
  if (!destination || destination.chainId !== route.destinationChainId || !same(destination.outbox,route.outbox) || !same(destination.messageHash,m.messageHash)) return awaiting("awaiting-canonical-destination-proof");
  if (destination.spent === true) return {status:"already-settled",id};
  if (destination.spent !== false || destination.proofVerified !== true || destination.confirmedRoot !== true) return awaiting("awaiting-confirmed-unspent-proof");
  if (destination.simulationOk !== true) return awaiting("awaiting-successful-read-only-simulation");
  // A same-receipt fee is not a delivery budget or a destination gas-cost proof.
  // No verified cost/denomination adapter exists in this increment; remain pending.
  return awaiting("delivery-cost-evidence-unavailable");
}
