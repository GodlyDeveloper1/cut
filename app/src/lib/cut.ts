import { useEffect, useState } from "react";
import { cutAbi, erc20Abi, getAddresses, identityAbi, publicClient, TUSD8 } from "./chain";

export type Offer = {
  id: number;
  merchant: `0x${string}`;
  payout: `0x${string}`;
  price: bigint;
  commissionBps: number;
  maxCommission: bigint;
  dailyCap: bigint;
  hold: number;
  active: boolean;
  sold: bigint;
  merchantId: bigint;
  name: string;
  uri: string;
  meta: OfferMeta;
};

export type OfferMeta = { description?: string; category?: string; url?: string };

export type Sale = {
  id: number;
  offerId: number;
  buyer: `0x${string}`;
  affId: number;
  affiliate: `0x${string}`;
  price: bigint;
  commission: bigint;
  fee: bigint;
  rebate: bigint;
  at: number;
  releaseAt: number;
  state: number; // 1 held, 2 paid, 3 refunded
};

export type Quote = { price: bigint; toMerchant: bigint; commission: bigint; fee: bigint; rebate: bigint; toAffiliate: bigint; releaseAt: bigint };

export const STATE = ["", "Held", "Paid", "Refunded"];

const read = (functionName: string, args: any[] = []) => {
  const { cut } = getAddresses();
  return publicClient.readContract({ address: cut as `0x${string}`, abi: cutAbi, functionName, args }) as Promise<any>;
};
const readId = (functionName: string, args: any[] = []) => {
  const { identity } = getAddresses();
  return publicClient.readContract({ address: identity as `0x${string}`, abi: identityAbi, functionName, args }) as Promise<any>;
};

export const deployed = () => !!getAddresses().cut;

// Offer metadata lives on-chain as a small JSON data URI so there's no server to keep alive.
export function encodeMeta(m: OfferMeta) {
  return "data:application/json," + encodeURIComponent(JSON.stringify(m));
}
export function decodeMeta(uri: string): OfferMeta {
  try {
    if (uri.startsWith("data:application/json,")) return JSON.parse(decodeURIComponent(uri.slice(22)));
  } catch {}
  return uri ? { url: uri } : {};
}

export async function getOffer(id: number): Promise<Offer> {
  const o = await read("offer", [BigInt(id)]);
  return {
    id,
    merchant: o.merchant,
    payout: o.payout,
    price: o.price,
    commissionBps: Number(o.commissionBps),
    maxCommission: o.maxCommission,
    dailyCap: o.dailyCap,
    hold: Number(o.hold),
    active: o.active,
    sold: o.sold,
    merchantId: o.merchantId,
    name: o.name,
    uri: o.uri,
    meta: decodeMeta(o.uri),
  };
}

export async function getOffers(ids?: number[]): Promise<Offer[]> {
  if (!ids) {
    const n = Number(await read("offerCount"));
    ids = Array.from({ length: Math.min(n, 60) }, (_, i) => n - i);
  }
  return Promise.all(ids.map(getOffer));
}

export async function getSale(id: number): Promise<Sale> {
  const s = await read("sales", [BigInt(id)]);
  return {
    id,
    offerId: Number(s[0]),
    buyer: s[1],
    affId: Number(s[2]),
    affiliate: s[3],
    price: s[4],
    commission: s[5],
    fee: s[6],
    rebate: s[7],
    at: Number(s[8]),
    releaseAt: Number(s[9]),
    state: Number(s[10]),
  };
}

export const getSales = (ids: readonly bigint[] | number[], limit = 50) =>
  Promise.all([...ids].slice(-limit).reverse().map((i) => getSale(Number(i))));

export const quote = (offerId: number, affId: number): Promise<Quote> => read("quote", [BigInt(offerId), BigInt(affId)]);
export const referralProblem = (offerId: number, affId: number, buyer: string): Promise<string> =>
  read("referralProblem", [BigInt(offerId), BigInt(affId), buyer]);

export async function stats() {
  const [offers, sales, fee] = await Promise.all([read("offerCount"), read("saleCount"), read("feeBps")]);
  return { offers: Number(offers), sales: Number(sales), feeBps: Number(fee) };
}

export async function affiliateStats(affId: number) {
  const [paid, pending, count, rebate, owner, uri] = await Promise.all([
    read("paidOut", [BigInt(affId)]),
    read("pendingOf", [BigInt(affId)]),
    read("salesCountOf", [BigInt(affId)]),
    read("rebateBps", [BigInt(affId)]),
    readId("ownerOf", [BigInt(affId)]).catch(() => undefined),
    readId("tokenURI", [BigInt(affId)]).catch(() => ""),
  ]);
  return { paid: paid as bigint, pending: pending as bigint, count: Number(count), rebateBps: Number(rebate), owner: owner as string | undefined, profile: decodeProfile(uri) };
}

export type Profile = { name?: string; kind?: "person" | "agent"; url?: string };
export function encodeProfile(p: Profile) {
  return "data:application/json," + encodeURIComponent(JSON.stringify({ type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1", ...p }));
}
export function decodeProfile(uri: string): Profile {
  try {
    if (uri?.startsWith("data:application/json,")) return JSON.parse(decodeURIComponent(uri.slice(22)));
  } catch {}
  return {};
}

// Identity ids owned by a wallet. The registry is small on testnet, so a scan is fine.
export async function identitiesOf(owner: string): Promise<number[]> {
  const total = Number(await readId("totalAgents"));
  const ids = Array.from({ length: Math.min(total, 300) }, (_, i) => i + 1);
  const owners = await Promise.all(ids.map((i) => readId("ownerOf", [BigInt(i)]).catch(() => "")));
  return ids.filter((_, i) => String(owners[i]).toLowerCase() === owner.toLowerCase());
}

export const identityProfile = async (id: number) => decodeProfile(await readId("tokenURI", [BigInt(id)]).catch(() => ""));

export const balanceOf = (a: string) => publicClient.readContract({ address: TUSD8, abi: erc20Abi, functionName: "balanceOf", args: [a as `0x${string}`] });
export const allowance = (a: string, spender: string) =>
  publicClient.readContract({ address: TUSD8, abi: erc20Abi, functionName: "allowance", args: [a as `0x${string}`, spender as `0x${string}`] });

// Small loader hook: re-runs when deps change, keeps the last good value on error.
export function useLoad<T>(fn: () => Promise<T>, deps: any[]): { data?: T; error?: string; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fn()
      .then((d) => live && (setData(d), setError(undefined)))
      .catch((e) => live && setError(String(e?.shortMessage || e?.message || e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { data, error, loading, reload: () => setN((x) => x + 1) };
}
