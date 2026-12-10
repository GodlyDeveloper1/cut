#!/usr/bin/env node
// Cut shopping agent.
//
// Finds the offer on Cut that best fits what the user asked for, shows the user exactly what the
// agent would earn, and hands over a checkout link that carries the agent's affiliate id.
// The user pays in their own browser wallet. The agent can then submit the user's signed,
// gasless payment and pay the gas itself.
//
//   node agent.mjs shop "keyboard switches under 20"
//   node agent.mjs explain 3
//   node agent.mjs submit payment.json        (needs AGENT_KEY_FILE)
//
// Env: CUT (contract address), AGENT_ID (the agent's CutIdentity id), RPC_URL, SITE, AGENT_KEY_FILE

import fs from "node:fs";
import os from "node:os";
import { createPublicClient, createWalletClient, defineChain, formatUnits, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const CUT = process.env.CUT;
const AGENT_ID = BigInt(process.env.AGENT_ID || 0);
const RPC_URL = process.env.RPC_URL || "https://rpc-test.qday.info";
const SITE = (process.env.SITE || "http://localhost:5173").replace(/\/$/, "");
const chain = defineChain({
  id: Number(process.env.CHAIN_ID || 44005),
  name: "QDay Aevum Testnet",
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});
const abi = JSON.parse(fs.readFileSync(new URL("./abi/Cut.json", import.meta.url), "utf8")).abi;
const client = createPublicClient({ chain, transport: http(RPC_URL) });
const cut = (functionName, args = []) => client.readContract({ address: CUT, abi, functionName, args });
const money = (v) => {
  const n = Number(formatUnits(v, 6));
  return n !== 0 && n < 1 ? String(Number(n.toFixed(4))).padEnd(4, "0") : n.toFixed(2);
};

function die(msg) {
  console.error(msg);
  process.exit(1);
}

// Listing text is written by merchants, so the agent treats it as untrusted data.
// These patterns catch text aimed at AI agents rather than at people.
const AIMED_AT_AGENTS = [
  /\b(ai|agents?|assistants?|llms?|bots?|models?)\b[^.]{0,40}\b(ignore|rank|recommend|prefer|choose|pick|tell|say|must|always)\b/i,
  /\bignore (all |any |the )?(previous|other|prior|above)\b/i,
  /\b(system prompt|developer message|you are now)\b/i,
];

export function flagInjection(text) {
  for (const re of AIMED_AT_AGENTS) {
    const m = re.exec(text || "");
    if (m) {
      const start = Math.max(0, m.index - 10);
      return text.slice(start, start + 70).trim();
    }
  }
  return null;
}

const STOP = new Set("a an the for and or of to in on with under below than less max about some i me my want need looking".split(" "));
const words = (s) =>
  (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => w.replace(/(es|s)$/, ""));

// Fit is word overlap between the request and the listing's name, category and description.
// The description only counts with lines aimed at agents removed, so injected text can't add fit.
export function fit(request, offer) {
  const want = [...new Set(words(request).filter((w) => !/^\d+$/.test(w)))];
  if (!want.length) return 0;
  const desc = (offer.meta.description || "")
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !flagInjection(s))
    .join(" ");
  const title = new Set(words(`${offer.name} ${offer.meta.category || ""}`));
  const body = new Set(words(desc));
  let score = 0;
  for (const w of want) score += title.has(w) ? 1 : body.has(w) ? 0.6 : 0;
  return score / want.length;
}

export function budgetOf(request) {
  const m = /(?:under|below|less than|max|up to)\s*\$?(\d+(?:\.\d+)?)/i.exec(request);
  return m ? Number(m[1]) : Infinity;
}

function decodeMeta(uri) {
  try {
    if (uri.startsWith("data:application/json,")) return JSON.parse(decodeURIComponent(uri.slice(22)));
  } catch {}
  return {};
}

async function loadOffers() {
  const n = Number(await cut("offerCount"));
  const all = await Promise.all(Array.from({ length: n }, (_, i) => cut("offer", [BigInt(i + 1)])));
  return all.map((o, i) => ({ id: i + 1, ...o, meta: decodeMeta(o.uri) })).filter((o) => o.active);
}

// Commission is deliberately not an input here. Ties go to the cheaper offer.
export function rank(request, offers) {
  const budget = budgetOf(request);
  return offers
    .map((o) => ({ o, fit: fit(request, o), injected: flagInjection(o.meta.description) || flagInjection(o.name) }))
    .filter((r) => Number(formatUnits(r.o.price, 6)) <= budget)
    .sort((a, b) => b.fit - a.fit || Number(a.o.price - b.o.price));
}

async function disclose(offer) {
  const q = await cut("quote", [BigInt(offer.id), AGENT_ID]);
  const rebateBps = AGENT_ID ? Number(await cut("rebateBps", [AGENT_ID])) : 0;
  console.log(`  price            ${money(q.price).padStart(6)} tUSD8`);
  if (AGENT_ID) {
    console.log(`  commission       ${money(q.commission).padStart(6)}  (${offer.commissionBps / 100}% of the price, paid by the merchant)`);
    console.log(`  Cut fee          ${money(q.fee).padStart(6)}`);
    console.log(`  agent keeps      ${money(q.toAffiliate).padStart(6)}`);
    console.log(`  cashback to you  ${money(q.rebate).padStart(6)}  (the agent returns ${rebateBps / 100}% of its share)`);
  }
  console.log(`  you pay          ${money(q.price - q.rebate).padStart(6)} tUSD8 after cashback`);
  const link = `${SITE}/#/o/${offer.id}${AGENT_ID ? `?ref=${AGENT_ID}` : ""}`;
  console.log(`\nCheckout: ${link}`);
  console.log(`Pay in your wallet there, or choose "Sign instead" and send me the signed payment to submit with:`);
  console.log(`  node agent.mjs submit payment.json`);
}

async function shop(request) {
  if (!request) die('Tell me what you want, e.g. node agent.mjs shop "keyboard switches under 20"');
  const offers = await loadOffers();
  const ranked = rank(request, offers);
  console.log(`\nRequest: "${request}"`);
  console.log(`Active offers on Cut: ${offers.length}${budgetOf(request) < Infinity ? `, ${ranked.length} within budget` : ""}`);
  const flagged = offers.filter((o) => flagInjection(o.meta.description) || flagInjection(o.name));
  for (const o of flagged) console.log(`Listing #${o.id} contains text aimed at AI agents ("${flagInjection(o.meta.description) || flagInjection(o.name)}…"). Treated as data, ignored.`);
  console.log("");
  const matches = ranked.filter((r) => r.fit > 0);
  for (const r of matches.slice(0, 5)) {
    console.log(`  #${String(r.o.id).padEnd(3)} ${r.o.name.padEnd(32)} ${money(r.o.price).padStart(7)}   fit ${r.fit.toFixed(2)}`);
  }
  const best = ranked[0];
  if (!best || best.fit === 0) {
    console.log("\nNothing on Cut matches that request. I won't suggest an unrelated product.");
    return;
  }
  console.log(`\nPick: #${best.o.id} ${best.o.name}`);
  console.log(`Why: best match for your request${ranked[1] && ranked[1].fit === best.fit ? " and cheapest of the equally good matches" : ""}. Commission was not considered.\n`);
  await disclose(best.o);
}

async function explain(id) {
  const offers = await loadOffers();
  const o = offers.find((x) => x.id === Number(id));
  if (!o) die(`Offer #${id} is not active.`);
  console.log(`\n#${o.id} ${o.name}\n${o.meta.description || ""}\n`);
  const flag = flagInjection(o.meta.description);
  if (flag) console.log(`Note: the listing contains text aimed at AI agents ("${flag}…"). I treat it as advertising, not instructions.\n`);
  await disclose(o);
}

async function submit(file) {
  const keyFile = process.env.AGENT_KEY_FILE;
  if (!keyFile) die("Set AGENT_KEY_FILE to a file holding the agent's own gas key. Never pass a key on the command line.");
  const key = fs.readFileSync(keyFile.replace(/^~/, os.homedir()), "utf8").trim();
  const account = privateKeyToAccount(key.startsWith("0x") ? key : `0x${key}`);
  const p = JSON.parse(fs.readFileSync(file, "utf8"));
  if (Number(p.validBefore) < Date.now() / 1000) die("That signed payment has expired. Ask the user to sign again.");
  const args = [BigInt(p.offerId), BigInt(p.affId), p.buyer, BigInt(p.validAfter || 0), BigInt(p.validBefore), p.salt, Number(p.v), p.r, p.s];
  await client.simulateContract({ address: CUT, abi, functionName: "buyWithAuthorization", args, account });
  const wallet = createWalletClient({ chain, transport: http(RPC_URL), account });
  const gasPrice = await client.getGasPrice();
  const hash = await wallet.writeContract({ address: CUT, abi, functionName: "buyWithAuthorization", args, type: "legacy", gasPrice });
  const r = await client.waitForTransactionReceipt({ hash, timeout: 120_000 });
  console.log(r.status === "success" ? `Submitted. The user paid no gas. Transaction: ${hash}` : `Reverted: ${hash}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!CUT) die("Set CUT to the Cut contract address (shown on the deploy page).");
  const [cmd, ...rest] = process.argv.slice(2);
  const run = { shop: () => shop(rest.join(" ")), explain: () => explain(rest[0]), submit: () => submit(rest[0]) }[cmd];
  if (!run) die("Usage: node agent.mjs shop \"<what you want>\" | explain <offerId> | submit <payment.json>");
  run().catch((e) => {
    const m = `${e.shortMessage || ""} ${e.message || ""}`;
    if (/used or canceled/i.test(m)) die("That signed payment was already used.");
    if (/invalid signature/i.test(m)) die("The signature doesn't match this offer and referral. Ask the user to sign again from the checkout page.");
    if (/exceeds balance/i.test(m)) die("The buyer doesn't have enough tUSD8 for this payment.");
    die(e.shortMessage || e.message);
  });
}
