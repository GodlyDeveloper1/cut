import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { decodeEventLog, keccak256, parseSignature, toHex } from "viem";
import { fresh, offer, reverts, usd } from "./setup.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);
const cutAbi = JSON.parse(fs.readFileSync(path.join(here, "../out/Cut.json"), "utf8")).abi;
const idAbi = JSON.parse(fs.readFileSync(path.join(here, "../out/CutIdentity.json"), "utf8")).abi;
const ZERO = "0x0000000000000000000000000000000000000000";

function events(receipt, abi, name) {
  return receipt.logs
    .map((l) => {
      try {
        return decodeEventLog({ abi, data: l.data, topics: l.topics });
      } catch {
        return undefined;
      }
    })
    .filter((e) => e && e.eventName === name);
}

async function signed(c, { offerId, affId, value, signer = c.buyer, buyerArg, validBefore, salt = keccak256(toHex(Math.random().toString())) }) {
  const nonce = await c.cut().read.saleNonce([BigInt(offerId), BigInt(affId), buyerArg ?? signer, salt]);
  const vb = validBefore ?? BigInt((await c.now()) + 3600);
  const sig = await c.wallet(signer).signTypedData({
    domain: { name: "tUSD8", version: "2", chainId: 44005, verifyingContract: c.tokenAddr },
    types: {
      ReceiveWithAuthorization: [
        { name: "from", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" },
        { name: "validBefore", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "ReceiveWithAuthorization",
    message: { from: buyerArg ?? signer, to: c.cutAddr, value, validAfter: 0n, validBefore: vb, nonce },
  });
  const { v, r, s } = parseSignature(sig);
  return [BigInt(offerId), BigInt(affId), buyerArg ?? signer, 0n, vb, salt, Number(v), r, s];
}

describe("CutIdentity", () => {
  test("register mints ids in order, sets the URI and emits Registered", async () => {
    const c = await fresh(); // fresh() registers #1 for the affiliate
    const r = await c.tx(c.id(c.other).write.register(["ipfs://two"]));
    const [e] = events(r, idAbi, "Registered");
    assert.equal(e.args.agentId, 2n);
    assert.equal(e.args.owner.toLowerCase(), c.other.toLowerCase());
    assert.equal(await c.id().read.totalAgents(), 2n);
    assert.equal(await c.id().read.tokenURI([2n]), "ipfs://two");
    assert.equal((await c.id().read.ownerOf([2n])).toLowerCase(), c.other.toLowerCase());
  });

  test("register with metadata stores every entry", async () => {
    const c = await fresh();
    const r = await c.tx(c.id(c.other).write.register(["ipfs://m", [{ key: "agentWallet", value: "0x1234" }, { key: "kind", value: toHex("agent") }]]));
    assert.equal(events(r, idAbi, "MetadataSet").length, 2);
    assert.equal(await c.id().read.getMetadata([2n, "agentWallet"]), "0x1234");
    assert.equal(await c.id().read.getMetadata([2n, "kind"]), toHex("agent"));
  });

  test("only the owner can change the URI or metadata", async () => {
    const c = await fresh();
    await reverts(c.id(c.other).simulate.setAgentURI([1n, "ipfs://x"], { account: c.other }), "NotOwner");
    await reverts(c.id(c.other).simulate.setMetadata([1n, "k", "0x01"], { account: c.other }), "NotOwner");
    await c.tx(c.id(c.affiliate).write.setAgentURI([1n, "ipfs://new"]));
    await c.tx(c.id(c.affiliate).write.setMetadata([1n, "k", "0x01"]));
    assert.equal(await c.id().read.tokenURI([1n]), "ipfs://new");
    assert.equal(await c.id().read.getMetadata([1n, "k"]), "0x01");
  });

  test("tokenURI of an id that doesn't exist reverts", async () => {
    const c = await fresh();
    await reverts(c.id().read.tokenURI([99n]), "ERC721NonexistentToken");
  });
});

describe("constructor and owner", () => {
  test("constructor rejects bad addresses and a fee above the cap", async () => {
    const c = await fresh();
    const { abi, bytecode } = JSON.parse(fs.readFileSync(path.join(here, "../out/Cut.json"), "utf8"));
    for (const args of [
      [ZERO, c.idAddr, c.owner, c.treasury, 100],
      [c.tokenAddr, ZERO, c.owner, c.treasury, 100],
      [c.tokenAddr, c.idAddr, c.owner, ZERO, 100],
      [c.tokenAddr, c.idAddr, c.owner, c.treasury, 2001],
    ]) {
      const hash = await c.wallet(c.owner).deployContract({ abi, bytecode, args, gas: 10_000_000n });
      const r = await c.pub.waitForTransactionReceipt({ hash });
      assert.equal(r.status, "reverted");
    }
  });

  test("setFee checks the treasury and emits FeeSet", async () => {
    const c = await fresh();
    await reverts(c.cut(c.owner).simulate.setFee([100, ZERO], { account: c.owner }), "BadInput");
    const r = await c.tx(c.cut(c.owner).write.setFee([0, c.other]));
    const [e] = events(r, cutAbi, "FeeSet");
    assert.equal(e.args.feeBps, 0);
    assert.equal((await c.cut().read.treasury()).toLowerCase(), c.other.toLowerCase());
  });

  test("ownership moves in two steps", async () => {
    const c = await fresh();
    await c.tx(c.cut(c.owner).write.transferOwnership([c.other]));
    assert.equal((await c.cut().read.owner()).toLowerCase(), c.owner.toLowerCase());
    await reverts(c.cut(c.other).simulate.setFee([100, c.treasury], { account: c.other }), "OwnableUnauthorizedAccount");
    await c.tx(c.cut(c.other).write.acceptOwnership());
    assert.equal((await c.cut().read.owner()).toLowerCase(), c.other.toLowerCase());
    await c.tx(c.cut(c.other).write.setFee([100, c.treasury]));
  });
});

describe("offers", () => {
  test("name must be 1 to 80 characters", async () => {
    const c = await fresh();
    await reverts(c.cut(c.merchant).simulate.createOffer(["", "", usd(1), 100, 0n, 0n, 0, ZERO, 0n], { account: c.merchant }), "BadInput");
    await reverts(c.cut(c.merchant).simulate.createOffer(["x".repeat(81), "", usd(1), 100, 0n, 0n, 0, ZERO, 0n], { account: c.merchant }), "BadInput");
    await c.tx(c.cut(c.merchant).write.createOffer(["x".repeat(80), "", usd(1), 100, 0n, 0n, 0, ZERO, 0n]));
  });

  test("return window is capped at 60 days and commission at 50%", async () => {
    const c = await fresh();
    await reverts(c.cut(c.merchant).simulate.createOffer(["X", "", usd(1), 100, 0n, 0n, 60 * 86400 + 1, ZERO, 0n], { account: c.merchant }), "BadInput");
    await c.tx(c.cut(c.merchant).write.createOffer(["X", "", usd(1), 5000, 0n, 0n, 60 * 86400, ZERO, 0n]));
    const o = await c.cut().read.offer([1n]);
    assert.equal(o.hold, 60 * 86400);
    assert.equal(o.commissionBps, 5000);
  });

  test("payout defaults to the merchant and OfferCreated carries the terms", async () => {
    const c = await fresh();
    const r = await c.tx(c.cut(c.merchant).write.createOffer(["Kit", "ipfs://kit", usd(9), 1500, 0n, 0n, 0, ZERO, 0n]));
    const [e] = events(r, cutAbi, "OfferCreated");
    assert.equal(e.args.offerId, 1n);
    assert.equal(e.args.price, usd(9));
    assert.equal(e.args.commissionBps, 1500);
    assert.equal(e.args.name, "Kit");
    const o = await c.cut().read.offer([1n]);
    assert.equal(o.payout.toLowerCase(), c.merchant.toLowerCase());
    assert.equal(o.uri, "ipfs://kit");
    assert.equal(o.active, true);
  });

  test("offersOf lists every offer of a merchant in order", async () => {
    const c = await fresh();
    await offer(c);
    await offer(c, { name: "Two" });
    await offer(c, { name: "Three" });
    assert.deepEqual(await c.cut().read.offersOf([c.merchant]), [1n, 2n, 3n]);
    assert.deepEqual(await c.cut().read.offersOf([c.other]), []);
  });

  test("updating terms only affects later sales", async () => {
    const c = await fresh();
    const id = await offer(c, { price: usd(10), bps: 2000 });
    await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
    const r = await c.tx(c.cut(c.merchant).write.updateOffer([BigInt(id), usd(20), 1000, 0n, 0n, 0, true]));
    assert.equal(events(r, cutAbi, "OfferUpdated").length, 1);
    await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(20)]));
    const s1 = await c.cut().read.sales([1n]);
    const s2 = await c.cut().read.sales([2n]);
    assert.equal(s1[4], usd(10));
    assert.equal(s1[5], usd(2));
    assert.equal(s2[4], usd(20));
    assert.equal(s2[5], usd(2));
  });

  test("updateOffer checks the new terms", async () => {
    const c = await fresh();
    const id = await offer(c);
    await reverts(c.cut(c.merchant).simulate.updateOffer([BigInt(id), 0n, 1000, 0n, 0n, 0, true], { account: c.merchant }), "BadInput");
    await reverts(c.cut(c.merchant).simulate.updateOffer([BigInt(id), usd(1), 6000, 0n, 0n, 0, true], { account: c.merchant }), "BadInput");
  });
});

describe("buying", () => {
  test("Sold carries the whole split", async () => {
    const c = await fresh();
    const id = await offer(c, { price: usd(10), bps: 2000 });
    await c.tx(c.cut(c.affiliate).write.setRebate([1n, 5000]));
    const r = await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
    const [e] = events(r, cutAbi, "Sold");
    assert.equal(e.args.saleId, 1n);
    assert.equal(e.args.offerId, BigInt(id));
    assert.equal(e.args.affId, 1n);
    assert.equal(e.args.buyer.toLowerCase(), c.buyer.toLowerCase());
    assert.equal(e.args.affiliate.toLowerCase(), c.affiliate.toLowerCase());
    assert.equal(e.args.price, usd(10));
    assert.equal(e.args.commission, usd(2));
    assert.equal(e.args.fee, usd(0.2));
    assert.equal(e.args.rebate, usd(0.9));
    const [rel] = events(r, cutAbi, "Released");
    assert.equal(rel.args.toAffiliate, usd(0.9));
  });

  test("a buyer who hasn't approved can't buy, and nothing changes", async () => {
    const c = await fresh();
    const id = await offer(c);
    await c.tx(c.token().write.mint([c.other, usd(50)]));
    await reverts(c.cut(c.other).simulate.buy([BigInt(id), 1n, usd(10)], { account: c.other }));
    assert.equal(await c.cut().read.saleCount(), 0n);
  });

  test("an offer that doesn't exist can't be bought", async () => {
    const c = await fresh();
    await reverts(c.cut(c.buyer).simulate.buy([42n, 0n, usd(10)], { account: c.buyer }), "OfferClosed");
  });

  test("a higher maxPrice still charges the exact price", async () => {
    const c = await fresh();
    const id = await offer(c, { price: usd(10) });
    const before = await c.bal(c.buyer);
    await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 0n, usd(999)]));
    assert.equal(before - (await c.bal(c.buyer)), usd(10));
  });

  test("zero commission: the affiliate is recorded but paid nothing and there's no fee", async () => {
    const c = await fresh();
    const id = await offer(c, { bps: 0 });
    await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
    assert.equal(await c.bal(c.merchant), usd(10));
    assert.equal(await c.bal(c.treasury), 0n);
    const s = await c.cut().read.sales([1n]);
    assert.equal(s[2], 1n);
    assert.equal(s[10], 2);
    assert.equal(await c.cut().read.salesCountOf([1n]), 1n);
  });

  test("with a zero fee the affiliate gets the whole commission", async () => {
    const c = await fresh({ feeBps: 0 });
    const id = await offer(c, { price: usd(10), bps: 2000 });
    await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
    assert.equal(await c.bal(c.affiliate), usd(2));
    assert.equal(await c.bal(c.treasury), 0n);
  });

  test("100% cashback: the buyer gets the affiliate's whole share", async () => {
    const c = await fresh();
    const id = await offer(c, { price: usd(10), bps: 2000 });
    await c.tx(c.cut(c.affiliate).write.setRebate([1n, 10000]));
    const before = await c.bal(c.buyer);
    await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
    assert.equal(await c.bal(c.affiliate), 0n);
    assert.equal(before - (await c.bal(c.buyer)), usd(8.2));
    await reverts(c.cut(c.affiliate).simulate.setRebate([1n, 10001], { account: c.affiliate }), "BadInput");
  });

  test("a ban only applies to the merchant who set it", async () => {
    const c = await fresh();
    const mine = await offer(c);
    await c.tx(c.cut(c.other).write.createOffer(["Other shop", "", usd(5), 1000, 0n, 0n, 0, ZERO, 0n]));
    await c.tx(c.cut(c.merchant).write.setBanned([1n, true]));
    await reverts(c.cut(c.buyer).simulate.buy([BigInt(mine), 1n, usd(10)], { account: c.buyer }), "AffiliateBanned");
    await c.tx(c.cut(c.buyer).write.buy([2n, 1n, usd(5)]));
    assert.equal(await c.cut().read.referralProblem([BigInt(mine), 1n, c.buyer]), "affiliate banned by merchant");
  });

  test("the payout wallet can't be the affiliate", async () => {
    const c = await fresh();
    const id = await offer(c, { payout: c.affiliate });
    await reverts(c.cut(c.buyer).simulate.buy([BigInt(id), 1n, usd(10)], { account: c.buyer }), "SelfReferral");
    assert.equal(await c.cut().read.referralProblem([BigInt(id), 1n, c.buyer]), "self-referral");
  });

  test("sales are listed per buyer, per offer and per affiliate", async () => {
    const c = await fresh();
    const a = await offer(c);
    const b = await offer(c, { name: "B", price: usd(5) });
    await c.tx(c.cut(c.buyer).write.buy([BigInt(a), 1n, usd(10)]));
    await c.tx(c.cut(c.buyer2).write.buy([BigInt(b), 0n, usd(5)]));
    await c.tx(c.cut(c.buyer).write.buy([BigInt(b), 1n, usd(5)]));
    assert.deepEqual(await c.cut().read.salesOfBuyer([c.buyer]), [1n, 3n]);
    assert.deepEqual(await c.cut().read.salesOfBuyer([c.buyer2]), [2n]);
    assert.deepEqual(await c.cut().read.salesOfOffer([BigInt(b)]), [2n, 3n]);
    assert.deepEqual(await c.cut().read.salesOfAffiliate([1n]), [1n, 3n]);
    assert.equal(await c.cut().read.revenueOf([c.merchant]), usd(20));
  });

  test("an affiliate id moved to a new wallet pays the new holder on later sales", async () => {
    const c = await fresh();
    const id = await offer(c);
    await c.tx(c.id(c.affiliate).write.transferFrom([c.affiliate, c.other, 1n]));
    await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
    assert.equal(await c.bal(c.other), usd(1.8));
    assert.equal(await c.bal(c.affiliate), 0n);
  });
});

describe("gasless", () => {
  test("an expired authorization is rejected", async () => {
    const c = await fresh();
    const id = await offer(c);
    const args = await signed(c, { offerId: id, affId: 1, value: usd(10), validBefore: BigInt((await c.now()) + 60) });
    await c.warp(120);
    await reverts(c.cut(c.relayer).simulate.buyWithAuthorization(args, { account: c.relayer }), "expired");
  });

  test("a signature from someone else can't spend the buyer's tokens", async () => {
    const c = await fresh();
    const id = await offer(c);
    const args = await signed(c, { offerId: id, affId: 1, value: usd(10), signer: c.buyer2, buyerArg: c.buyer });
    await reverts(c.cut(c.relayer).simulate.buyWithAuthorization(args, { account: c.relayer }), "invalid signature");
  });

  test("the relayer can't change the offer or the buyer", async () => {
    const c = await fresh();
    const a = await offer(c);
    await offer(c, { name: "Same price" });
    const args = await signed(c, { offerId: a, affId: 1, value: usd(10) });
    const otherOffer = [...args];
    otherOffer[0] = 2n;
    await reverts(c.cut(c.relayer).simulate.buyWithAuthorization(otherOffer, { account: c.relayer }), "invalid signature");
    const otherBuyer = [...args];
    otherBuyer[2] = c.buyer2;
    await reverts(c.cut(c.relayer).simulate.buyWithAuthorization(otherBuyer, { account: c.relayer }));
  });

  test("two signatures with different salts are two separate purchases", async () => {
    const c = await fresh();
    const id = await offer(c);
    await c.tx(c.cut(c.relayer).write.buyWithAuthorization(await signed(c, { offerId: id, affId: 1, value: usd(10) })));
    await c.tx(c.cut(c.relayer).write.buyWithAuthorization(await signed(c, { offerId: id, affId: 1, value: usd(10) })));
    assert.equal(await c.cut().read.saleCount(), 2n);
    assert.equal(await c.bal(c.affiliate), usd(3.6));
  });

  test("the relayer pays no tokens and the buyer sends no transaction", async () => {
    const c = await fresh();
    const id = await offer(c);
    const nonce0 = await c.pub.getTransactionCount({ address: c.buyer });
    const before = await c.bal(c.relayer);
    await c.tx(c.cut(c.relayer).write.buyWithAuthorization(await signed(c, { offerId: id, affId: 1, value: usd(10) })));
    assert.equal(await c.pub.getTransactionCount({ address: c.buyer }), nonce0);
    assert.equal(await c.bal(c.relayer), before);
  });
});

describe("return windows", () => {
  test("releaseMany skips sales that aren't ready instead of failing", async () => {
    const c = await fresh();
    const now = await offer(c);
    const held = await offer(c, { name: "Held", hold: 3600 });
    await c.tx(c.cut(c.buyer).write.buy([BigInt(now), 1n, usd(10)])); // #1 paid
    await c.tx(c.cut(c.buyer).write.buy([BigInt(held), 1n, usd(10)])); // #2 held
    await c.tx(c.cut(c.other).write.releaseMany([[1n, 2n, 99n]]));
    assert.equal((await c.cut().read.sales([2n]))[10], 1);
    await c.warp(3600);
    const r = await c.tx(c.cut(c.other).write.releaseMany([[1n, 2n]]));
    assert.equal(events(r, cutAbi, "Released").length, 1);
    assert.equal((await c.cut().read.sales([2n]))[10], 2);
  });

  test("pendingOf adds up several held sales and drops as they settle", async () => {
    const c = await fresh();
    const id = await offer(c, { hold: 3600 });
    for (let i = 0; i < 3; i++) await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
    assert.equal(await c.cut().read.pendingOf([1n]), usd(6));
    await c.tx(c.token(c.merchant).write.approve([c.cutAddr, usd(100)]));
    await c.tx(c.cut(c.merchant).write.refund([2n]));
    assert.equal(await c.cut().read.pendingOf([1n]), usd(4));
    await c.warp(3600);
    await c.tx(c.cut(c.other).write.releaseMany([[1n, 3n]]));
    assert.equal(await c.cut().read.pendingOf([1n]), 0n);
    assert.equal(await c.cut().read.paidOut([1n]), usd(3.6));
  });

  test("Refunded event and the merchant needs an approval to refund", async () => {
    const c = await fresh();
    const id = await offer(c, { hold: 3600 });
    await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
    await reverts(c.cut(c.merchant).simulate.refund([1n], { account: c.merchant }));
    assert.equal((await c.cut().read.sales([1n]))[10], 1);
    await c.tx(c.token(c.merchant).write.approve([c.cutAddr, usd(8)]));
    const r = await c.tx(c.cut(c.merchant).write.refund([1n]));
    const [e] = events(r, cutAbi, "Refunded");
    assert.equal(e.args.amount, usd(10));
    assert.equal(e.args.clawedBack, usd(2));
    await reverts(c.cut(c.merchant).simulate.refund([1n], { account: c.merchant }), "NotHeld");
  });

  test("held commission goes to the wallet recorded at sale time, even if the id moves", async () => {
    const c = await fresh();
    const id = await offer(c, { hold: 3600 });
    await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
    await c.tx(c.id(c.affiliate).write.transferFrom([c.affiliate, c.other, 1n]));
    await c.warp(3600);
    await c.tx(c.cut(c.other).write.release([1n]));
    assert.equal(await c.bal(c.affiliate), usd(1.8));
    assert.equal(await c.bal(c.other), 0n);
  });

  test("a sale with a hold but zero commission is paid at once", async () => {
    const c = await fresh();
    const id = await offer(c, { bps: 0, hold: 3600 });
    await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
    assert.equal((await c.cut().read.sales([1n]))[10], 2);
    assert.equal(await c.cut().read.pendingOf([1n]), 0n);
  });
});

describe("quotes", () => {
  test("a direct sale quotes everything to the merchant", async () => {
    const c = await fresh();
    const id = await offer(c);
    const q = await c.cut().read.quote([BigInt(id), 0n]);
    assert.equal(q.toMerchant, usd(10));
    assert.equal(q.commission, 0n);
    assert.equal(await c.cut().read.referralProblem([BigInt(id), 0n, c.buyer]), "");
  });

  test("the quote shows what's left of the daily cap", async () => {
    const c = await fresh();
    const id = await offer(c, { price: usd(10), bps: 2000, dailyCap: usd(3) });
    assert.equal((await c.cut().read.quote([BigInt(id), 1n])).commission, usd(2));
    await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
    assert.equal((await c.cut().read.quote([BigInt(id), 1n])).commission, usd(1));
    // the cap is per affiliate: a different affiliate still gets the full rate
    await c.tx(c.id(c.other).write.register(["ipfs://2"]));
    assert.equal((await c.cut().read.quote([BigInt(id), 2n])).commission, usd(2));
  });

  test("the quote's release time follows the offer's window", async () => {
    const c = await fresh();
    const id = await offer(c, { hold: 7200 });
    const q = await c.cut().read.quote([BigInt(id), 1n]);
    const now = BigInt(await c.now());
    assert.ok(q.releaseAt >= now + 7200n && q.releaseAt <= now + 7210n);
  });

  test("referralProblem is empty for a valid referral", async () => {
    const c = await fresh();
    const id = await offer(c);
    assert.equal(await c.cut().read.referralProblem([BigInt(id), 1n, c.buyer]), "");
  });
});
