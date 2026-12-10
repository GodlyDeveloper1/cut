import { test } from "node:test";
import assert from "node:assert/strict";
import { keccak256, parseSignature, toHex } from "viem";
import { fresh, offer, usd } from "./setup.mjs";

// Random sequences of buys, gasless buys, refunds, releases and time jumps.
// After every step:
//   1. tUSD8 held by Cut == sum of pendingOf over all affiliates == sum of commission on Held sales
//   2. no token is created or destroyed: the sum over every holder equals what was minted
//   3. every sale's parts add up to its price, and a sale never leaves the Refunded or Paid state

const STEPS = 70;

async function signedBuy(c, buyer, offerId, affId, price) {
  const salt = keccak256(toHex(Math.random().toString()));
  const nonce = await c.cut().read.saleNonce([BigInt(offerId), BigInt(affId), buyer, salt]);
  const vb = BigInt((await c.now()) + 3600);
  const sig = await c.wallet(buyer).signTypedData({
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
    message: { from: buyer, to: c.cutAddr, value: price, validAfter: 0n, validBefore: vb, nonce },
  });
  const { v, r, s } = parseSignature(sig);
  return [BigInt(offerId), BigInt(affId), buyer, 0n, vb, salt, Number(v), r, s];
}

for (const seed of [11, 2026]) {
  test(`invariants hold over ${STEPS} random steps (seed ${seed})`, async () => {
    const c = await fresh({ feeBps: 1000 });
    let x = seed;
    const rnd = (n) => ((x = (x * 1103515245 + 12345) % 2 ** 31), (x >>> 15) % n); // high bits: the low bits of this LCG cycle

    // affiliate #2 belongs to `other`; both affiliates give some cashback
    await c.tx(c.id(c.other).write.register(["ipfs://two"]));
    await c.tx(c.cut(c.affiliate).write.setRebate([1n, 2500]));
    await c.tx(c.cut(c.other).write.setRebate([2n, 10000]));

    const offers = [
      await offer(c, { price: usd(7), bps: 2000, hold: 0 }),
      await offer(c, { price: usd(3.33), bps: 5000, hold: 3600, maxCommission: usd(1) }),
      await offer(c, { price: usd(12.5), bps: 1500, hold: 86400, dailyCap: usd(4) }),
    ];
    const prices = { [offers[0]]: usd(7), [offers[1]]: usd(3.33), [offers[2]]: usd(12.5) };

    // the merchant needs funds and an approval to refund
    await c.tx(c.token().write.mint([c.merchant, usd(500)]));
    await c.tx(c.token(c.merchant).write.approve([c.cutAddr, usd(1_000_000)]));
    const minted = usd(1000) * 2n + usd(500); // fresh() mints 1000 to each buyer
    const holders = [c.merchant, c.affiliate, c.other, c.buyer, c.buyer2, c.treasury, c.cutAddr];
    const buyers = [c.buyer, c.buyer2];
    const finalStates = new Map();
    let refunds = 0, gasless = 0;
    const wasHeld = new Set();

    for (let step = 0; step < STEPS; step++) {
      const op = rnd(10);
      const count = Number(await c.cut().read.saleCount());
      if (op < 5) {
        const o = offers[rnd(3)];
        const b = buyers[rnd(2)];
        const aff = BigInt(rnd(3)); // 0 = direct
        if (rnd(3) === 0) {
          await c.tx(c.cut(c.relayer).write.buyWithAuthorization(await signedBuy(c, b, o, aff, prices[o])));
          gasless++;
        }
        else await c.tx(c.cut(b).write.buy([BigInt(o), aff, prices[o]]));
      } else if (op < 7 && count) {
        const id = BigInt(1 + rnd(count));
        const s = await c.cut().read.sales([id]);
        if (s[10] === 1 && BigInt(await c.now()) < s[9]) {
          await c.tx(c.cut(c.merchant).write.refund([id]));
          refunds++;
        }
      } else if (op < 9 && count) {
        await c.tx(c.cut(c.other).write.releaseMany([[...Array(count)].map((_, i) => BigInt(i + 1))]));
      } else {
        await c.warp([600, 3600, 43200, 90000][rnd(4)]);
      }

      // 1. escrow equals what is owed
      const n = Number(await c.cut().read.saleCount());
      let heldSum = 0n;
      for (let i = 1; i <= n; i++) {
        const s = await c.cut().read.sales([BigInt(i)]);
        const [price, commission, fee, rebate, state] = [s[4], s[5], s[6], s[7], s[10]];
        // 3. parts never exceed the price and terminal states never change
        assert.ok(commission <= price && fee + rebate <= commission, `sale ${i} parts`);
        if (finalStates.has(i)) assert.equal(state, finalStates.get(i), `sale ${i} left a final state`);
        if (state === 2 || state === 3) finalStates.set(i, state);
        if (state === 1) {
          heldSum += commission;
          wasHeld.add(i);
        }
      }
      const pending = (await c.cut().read.pendingOf([1n])) + (await c.cut().read.pendingOf([2n])) + (await c.cut().read.pendingOf([0n]));
      const escrow = await c.bal(c.cutAddr);
      assert.equal(escrow, heldSum, `step ${step}: escrow ${escrow} != held commission ${heldSum}`);
      assert.equal(pending, heldSum, `step ${step}: pendingOf sum ${pending} != held commission ${heldSum}`);

      // 2. conservation
      let total = 0n;
      for (const h of holders) total += await c.bal(h);
      assert.equal(total, minted, `step ${step}: tokens created or lost`);
    }
    const released = [...wasHeld].filter((i) => finalStates.get(i) === 2).length;
    assert.ok(Number(await c.cut().read.saleCount()) > 10, "the run should make real sales");
    assert.ok(refunds > 0 && released > 0 && gasless > 0, `run should exercise everything: ${refunds} refunds, ${released} releases, ${gasless} gasless`);
  });
}
