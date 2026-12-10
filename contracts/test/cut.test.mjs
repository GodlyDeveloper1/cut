import { test } from "node:test";
import assert from "node:assert/strict";
import { keccak256, parseSignature, toHex } from "viem";
import { fresh, offer, reverts, usd } from "./setup.mjs";

const ZERO = "0x0000000000000000000000000000000000000000";

async function signBuy(ctx, { offerId, affId, value, salt = keccak256(toHex(Math.random().toString())), signer = ctx.buyer, validBefore }) {
  const nonce = await ctx.cut().read.saleNonce([BigInt(offerId), BigInt(affId), signer, salt]);
  const vb = validBefore ?? BigInt((await ctx.now()) + 3600);
  const sig = await ctx.wallet(signer).signTypedData({
    domain: { name: "tUSD8", version: "2", chainId: 44005, verifyingContract: ctx.tokenAddr },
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
    message: { from: signer, to: ctx.cutAddr, value, validAfter: 0n, validBefore: vb, nonce },
  });
  const { v, r, s } = parseSignature(sig);
  return { args: [BigInt(offerId), BigInt(affId), signer, 0n, vb, salt, Number(v), r, s], salt };
}

test("direct sale pays the merchant everything and charges no fee", async () => {
  const c = await fresh();
  const id = await offer(c);
  await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 0n, usd(10)]));
  assert.equal(await c.bal(c.merchant), usd(10));
  assert.equal(await c.bal(c.treasury), 0n);
  assert.equal(await c.bal(c.cutAddr), 0n);
});

test("affiliate sale splits in one transaction", async () => {
  const c = await fresh();
  const id = await offer(c, { price: usd(10), bps: 2000 });
  const before = await c.bal(c.buyer);
  const r = await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
  assert.equal(await c.bal(c.merchant), usd(8));
  assert.equal(await c.bal(c.affiliate), usd(1.8));
  assert.equal(await c.bal(c.treasury), usd(0.2));
  assert.equal(before - (await c.bal(c.buyer)), usd(10));
  assert.equal(await c.bal(c.cutAddr), 0n);
  // three payouts in the same receipt
  const transfers = r.logs.filter((l) => l.address.toLowerCase() === c.tokenAddr.toLowerCase());
  assert.equal(transfers.length, 4); // buyer -> Cut, Cut -> merchant, Cut -> affiliate, Cut -> treasury
  assert.equal(await c.cut().read.paidOut([1n]), usd(1.8));
  assert.equal(await c.cut().read.salesCountOf([1n]), 1n);
});

test("affiliate can pass part of the commission back to the buyer", async () => {
  const c = await fresh();
  const id = await offer(c, { price: usd(10), bps: 2000 });
  await c.tx(c.cut(c.affiliate).write.setRebate([1n, 5000]));
  const before = await c.bal(c.buyer);
  await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
  assert.equal(await c.bal(c.affiliate), usd(0.9));
  assert.equal(before - (await c.bal(c.buyer)), usd(9.1));
  assert.equal(await c.bal(c.treasury), usd(0.2));
  await reverts(c.cut(c.other).simulate.setRebate([1n, 100], { account: c.other }), "NotIdentityOwner");
});

test("per-sale cap limits the commission", async () => {
  const c = await fresh();
  const id = await offer(c, { price: usd(100), bps: 3000, maxCommission: usd(5) });
  await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(100)]));
  assert.equal(await c.bal(c.merchant), usd(95));
  assert.equal(await c.bal(c.affiliate), usd(4.5));
});

test("daily cap per affiliate shrinks the commission, then resets next day", async () => {
  const c = await fresh();
  const id = await offer(c, { price: usd(10), bps: 2000, dailyCap: usd(3) });
  await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)])); // 2
  await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)])); // only 1 left
  await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)])); // 0 left
  assert.equal(await c.bal(c.merchant), usd(8 + 9 + 10));
  assert.equal(await c.cut().read.paidOut([1n]), usd(2.7));
  const s3 = await c.cut().read.sales([3n]);
  assert.equal(s3[10], 2); // State.Paid even with zero commission
  await c.warp(86400);
  await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
  assert.equal(await c.cut().read.paidOut([1n]), usd(4.5));
});

test("self-referral, bans and unknown affiliates are rejected", async () => {
  const c = await fresh();
  const id = await offer(c);
  // affiliate buying through their own link
  await c.tx(c.token().write.mint([c.affiliate, usd(50)]));
  await c.tx(c.token(c.affiliate).write.approve([c.cutAddr, usd(50)]));
  await reverts(c.cut(c.affiliate).simulate.buy([BigInt(id), 1n, usd(10)], { account: c.affiliate }), "SelfReferral");
  assert.equal(await c.cut().read.referralProblem([BigInt(id), 1n, c.affiliate]), "self-referral");
  // merchant referring their own offer
  await c.tx(c.id(c.merchant).write.register(["ipfs://m"]));
  await reverts(c.cut(c.buyer).simulate.buy([BigInt(id), 2n, usd(10)], { account: c.buyer }), "SelfReferral");
  // ban, then unban
  await c.tx(c.cut(c.merchant).write.setBanned([1n, true]));
  await reverts(c.cut(c.buyer).simulate.buy([BigInt(id), 1n, usd(10)], { account: c.buyer }), "AffiliateBanned");
  await c.tx(c.cut(c.merchant).write.setBanned([1n, false]));
  await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
  await reverts(c.cut(c.buyer).simulate.buy([BigInt(id), 99n, usd(10)], { account: c.buyer }), "UnknownAffiliate");
  assert.equal(await c.cut().read.referralProblem([BigInt(id), 99n, c.buyer]), "unknown affiliate");
});

test("held commission: released after the window by anyone", async () => {
  const c = await fresh();
  const id = await offer(c, { hold: 7 * 86400 });
  await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
  assert.equal(await c.bal(c.merchant), usd(8));
  assert.equal(await c.bal(c.cutAddr), usd(2));
  assert.equal(await c.cut().read.pendingOf([1n]), usd(2));
  await reverts(c.cut(c.other).simulate.release([1n], { account: c.other }), "StillHeld");
  await c.warp(7 * 86400);
  await c.tx(c.cut(c.other).write.releaseMany([[1n]]));
  assert.equal(await c.bal(c.affiliate), usd(1.8));
  assert.equal(await c.bal(c.treasury), usd(0.2));
  assert.equal(await c.cut().read.pendingOf([1n]), 0n);
  await reverts(c.cut(c.other).simulate.release([1n], { account: c.other }), "NotHeld");
});

test("refund inside the hold window claws the commission back", async () => {
  const c = await fresh();
  const id = await offer(c, { hold: 86400 });
  const start = await c.bal(c.buyer);
  await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
  await reverts(c.cut(c.other).simulate.refund([1n], { account: c.other }), "NotMerchant");
  await c.tx(c.token(c.merchant).write.approve([c.cutAddr, usd(8)]));
  await c.tx(c.cut(c.merchant).write.refund([1n]));
  assert.equal(await c.bal(c.buyer), start);
  assert.equal(await c.bal(c.merchant), 0n);
  assert.equal(await c.bal(c.affiliate), 0n);
  assert.equal(await c.bal(c.cutAddr), 0n);
  assert.equal(await c.cut().read.pendingOf([1n]), 0n);

  await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
  await c.warp(86400);
  await reverts(c.cut(c.merchant).simulate.refund([2n], { account: c.merchant }), "HoldOver");
});

test("gasless buy: relayed, bound to offer and affiliate, not replayable", async () => {
  const c = await fresh();
  const id = await offer(c);
  await c.tx(c.id(c.other).write.register(["ipfs://other"])); // affiliate #2
  const { args } = await signBuy(c, { offerId: id, affId: 1, value: usd(10) });

  // relayer tries to swap in their own referral: the nonce no longer matches the signature
  const swapped = [...args];
  swapped[1] = 2n;
  await reverts(c.cut(c.relayer).simulate.buyWithAuthorization(swapped, { account: c.relayer }), "invalid signature");

  const before = await c.bal(c.buyer);
  await c.tx(c.cut(c.relayer).write.buyWithAuthorization(args));
  assert.equal(before - (await c.bal(c.buyer)), usd(10));
  assert.equal(await c.bal(c.affiliate), usd(1.8));
  assert.equal((await c.cut().read.sales([1n]))[1].toLowerCase(), c.buyer.toLowerCase());

  await reverts(c.cut(c.relayer).simulate.buyWithAuthorization(args, { account: c.relayer }), "used or canceled");
});

test("price changes never charge the buyer more than they agreed", async () => {
  const c = await fresh();
  const id = await offer(c);
  const { args } = await signBuy(c, { offerId: id, affId: 1, value: usd(10) });
  await c.tx(c.cut(c.merchant).write.updateOffer([BigInt(id), usd(12), 2000, 0n, 0n, 0, true]));
  await reverts(c.cut(c.buyer).simulate.buy([BigInt(id), 1n, usd(10)], { account: c.buyer }), "PriceChanged");
  await reverts(c.cut(c.relayer).simulate.buyWithAuthorization(args, { account: c.relayer }), "invalid signature");
  await c.tx(c.cut(c.merchant).write.updateOffer([BigInt(id), usd(12), 2000, 0n, 0n, 0, false]));
  await reverts(c.cut(c.buyer).simulate.buy([BigInt(id), 0n, usd(12)], { account: c.buyer }), "OfferClosed");
  await reverts(
    c.cut(c.other).simulate.updateOffer([BigInt(id), usd(1), 2000, 0n, 0n, 0, true], { account: c.other }),
    "NotMerchant"
  );
});

test("offer terms and fee have hard limits", async () => {
  const c = await fresh();
  await reverts(
    c.cut(c.merchant).simulate.createOffer(["X", "", usd(1), 5001, 0n, 0n, 0, ZERO, 0n], { account: c.merchant }),
    "BadInput"
  );
  await reverts(
    c.cut(c.merchant).simulate.createOffer(["X", "", 0n, 100, 0n, 0n, 0, ZERO, 0n], { account: c.merchant }),
    "BadInput"
  );
  await reverts(
    c.cut(c.merchant).simulate.createOffer(["X", "", usd(1), 100, 0n, 0n, 0, ZERO, 1n], { account: c.merchant }),
    "NotIdentityOwner"
  );
  await reverts(c.cut(c.owner).simulate.setFee([2001, c.treasury], { account: c.owner }), "BadInput");
  await reverts(c.cut(c.other).simulate.setFee([100, c.treasury], { account: c.other }), "OwnableUnauthorizedAccount");
  await c.tx(c.cut(c.owner).write.setFee([2000, c.treasury]));
  assert.equal(await c.cut().read.feeBps(), 2000);
});

test("linked merchant identity and payout wallet", async () => {
  const c = await fresh();
  await c.tx(c.id(c.merchant).write.register(["ipfs://shop"])); // #2
  const id = await offer(c, { merchantId: 2n, payout: c.other });
  await c.tx(c.cut(c.buyer).write.buy([BigInt(id), 1n, usd(10)]));
  assert.equal(await c.bal(c.other), usd(8));
  const o = await c.cut().read.offer([BigInt(id)]);
  assert.equal(o.merchantId, 2n);
  assert.equal(o.sold, 1n);
  assert.deepEqual(await c.cut().read.offersOf([c.merchant]), [1n]);
  assert.deepEqual(await c.cut().read.salesOfAffiliate([1n]), [1n]);
  assert.deepEqual(await c.cut().read.salesOfBuyer([c.buyer]), [1n]);
});

test("random sales: the quote is exact and no token is created or stuck", async () => {
  const c = await fresh({ feeBps: 1500 });
  await c.tx(c.cut(c.affiliate).write.setRebate([1n, 3333]));
  let seed = 7;
  const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), (seed >>> 15) % n);
  for (let i = 0; i < 40; i++) {
    const price = BigInt(1 + rnd(5_000_000_000));
    const bps = rnd(5001);
    const max = rnd(3) === 0 ? BigInt(rnd(1_000_000_000)) : 0n;
    const id = await offer(c, { price, bps, maxCommission: max });
    const aff = rnd(4) === 0 ? 0n : 1n;
    const q = await c.cut().read.quote([BigInt(id), aff]);
    const m0 = await c.bal(c.merchant), a0 = await c.bal(c.affiliate), t0 = await c.bal(c.treasury), b0 = await c.bal(c.buyer2);
    await c.tx(c.token().write.mint([c.buyer2, price]));
    await c.tx(c.cut(c.buyer2).write.buy([BigInt(id), aff, price]));
    const dm = (await c.bal(c.merchant)) - m0, da = (await c.bal(c.affiliate)) - a0, dt = (await c.bal(c.treasury)) - t0;
    const db = b0 + price - (await c.bal(c.buyer2));
    assert.equal(dm, q.toMerchant);
    assert.equal(da, q.toAffiliate);
    assert.equal(dt, q.fee);
    assert.equal(db, price - q.rebate);
    assert.equal(dm + da + dt + q.rebate, price);
    if (max) assert.ok(q.commission <= max);
    assert.ok(q.commission * 10_000n <= price * 5000n);
  }
  assert.equal(await c.bal(c.cutAddr), 0n);
});
