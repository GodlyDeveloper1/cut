import fs from "node:fs";
import path from "node:path";
import ganache from "ganache";
import { createPublicClient, createTestClient, createWalletClient, custom, defineChain, getContract } from "viem";

const here = path.dirname(new URL(import.meta.url).pathname);
const art = (n) => JSON.parse(fs.readFileSync(path.join(here, "../out", `${n}.json`), "utf8"));

export const chain = defineChain({
  id: 44005,
  name: "local",
  nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["http://localhost"] } },
});

export const usd = (n) => BigInt(Math.round(n * 1e6));

export async function fresh({ feeBps = 1000 } = {}) {
  const provider = ganache.provider({
    chain: { chainId: 44005, hardfork: "shanghai" },
    wallet: { deterministic: true, totalAccounts: 8 },
    logging: { quiet: true },
  });
  // viem asks for wallet_sendTransaction first; ganache only knows eth_sendTransaction
  const transport = custom({
    request: ({ method, params }) => {
      if (method === "wallet_sendTransaction" || method === "eth_sendTransaction") {
        method = "eth_sendTransaction";
        params = [{ gas: "0x989680", ...params[0] }]; // ganache otherwise defaults to 90k gas
      }
      if (method === "eth_signTypedData_v4" && typeof params[1] === "string") params = [params[0], JSON.parse(params[1])];
      return provider.request({ method, params }).catch((e) => {
        // hand revert data back the way a normal node does, so viem can decode custom errors
        const data = e?.data?.result ?? e?.data;
        if (typeof data === "string" && data.startsWith("0x")) throw Object.assign(new Error("execution reverted"), { code: 3, data });
        throw e;
      });
    },
  });
  const pub = createPublicClient({ chain, transport });
  const test = createTestClient({ chain, transport, mode: "ganache" });
  const addrs = await provider.request({ method: "eth_accounts", params: [] });
  const [owner, merchant, affiliate, buyer, relayer, treasury, other, buyer2] = addrs;
  const wallet = (account) => createWalletClient({ chain, transport, account });

  async function deploy(name, args = [], from = owner) {
    const { abi, bytecode } = art(name);
    const hash = await wallet(from).deployContract({ abi, bytecode, args, gas: 10_000_000n });
    const r = await pub.waitForTransactionReceipt({ hash });
    return r.contractAddress;
  }

  const tokenAddr = await deploy("MockUSD");
  const idAddr = await deploy("CutIdentity");
  const cutAddr = await deploy("Cut", [tokenAddr, idAddr, owner, treasury, feeBps]);

  const as = (name, address, from) => getContract({ address, abi: art(name).abi, client: { public: pub, wallet: wallet(from) } });

  // send a tx and wait; returns the receipt so tests can check status
  async function tx(promise) {
    const hash = await promise;
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") { const t = await pub.getTransaction({ hash }); throw new Error("reverted gas=" + r.gasUsed + "/" + t.gas + " to=" + t.to); }
    return r;
  }

  const ctx = {
    provider, pub, test, owner, merchant, affiliate, buyer, buyer2, relayer, treasury, other,
    tokenAddr, idAddr, cutAddr, wallet, tx,
    token: (from = owner) => as("MockUSD", tokenAddr, from),
    id: (from = owner) => as("CutIdentity", idAddr, from),
    cut: (from = owner) => as("Cut", cutAddr, from),
    bal: (a) => as("MockUSD", tokenAddr, owner).read.balanceOf([a]),
    async warp(seconds) {
      await provider.request({ method: "evm_increaseTime", params: [seconds] });
      await provider.request({ method: "evm_mine", params: [] });
    },
    async now() {
      const b = await pub.getBlock();
      return Number(b.timestamp);
    },
  };

  // affiliate identity #1 belongs to `affiliate`
  await tx(ctx.id(affiliate).write.register(["ipfs://affiliate"]));
  for (const a of [buyer, buyer2]) {
    await tx(ctx.token().write.mint([a, usd(1000)]));
    await tx(ctx.token(a).write.approve([cutAddr, usd(1_000_000)]));
  }
  return ctx;
}

export async function offer(ctx, o = {}) {
  const t = {
    name: "Course",
    uri: "",
    price: usd(10),
    bps: 2000,
    maxCommission: 0n,
    dailyCap: 0n,
    hold: 0,
    payout: "0x0000000000000000000000000000000000000000",
    merchantId: 0n,
    ...o,
  };
  await ctx.tx(
    ctx.cut(ctx.merchant).write.createOffer([t.name, t.uri, t.price, t.bps, t.maxCommission, t.dailyCap, t.hold, t.payout, t.merchantId])
  );
  return Number(await ctx.cut().read.offerCount());
}

export async function reverts(promise, name) {
  try {
    await promise;
  } catch (e) {
    const msg = String(e?.shortMessage || "") + String(e?.message || "") + JSON.stringify(e?.cause?.data ?? "", (k, v) => (typeof v === "bigint" ? v.toString() : v));
    if (name && !msg.includes(name)) throw new Error(`expected revert ${name}, got: ${msg.slice(0, 300)}`);
    return;
  }
  throw new Error(`expected revert${name ? " " + name : ""}`);
}
