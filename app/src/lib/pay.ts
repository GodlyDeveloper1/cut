import { parseSignature, toHex, type WalletClient } from "viem";
import { cutAbi, getAddresses, publicClient, TOKEN_DOMAIN } from "./chain";

// A signed payment: the buyer authorizes tUSD8 to move `price` into Cut for exactly this offer and
// affiliate. Anyone can submit it (merchant, affiliate, an agent), so the buyer needs no gas.
export type SignedPayment = {
  offerId: string;
  affId: string;
  buyer: `0x${string}`;
  value: string;
  validAfter: string;
  validBefore: string;
  salt: `0x${string}`;
  v: number;
  r: `0x${string}`;
  s: `0x${string}`;
};

const types = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export async function signPayment(wallet: WalletClient, buyer: `0x${string}`, offerId: number, affId: number, price: bigint, ttl = 3600): Promise<SignedPayment> {
  const cut = getAddresses().cut as `0x${string}`;
  const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const nonce = (await publicClient.readContract({ address: cut, abi: cutAbi, functionName: "saleNonce", args: [BigInt(offerId), BigInt(affId), buyer, salt] })) as `0x${string}`;
  const validBefore = BigInt(Math.floor(Date.now() / 1000) + ttl);
  const sig = await wallet.signTypedData({
    account: buyer,
    domain: TOKEN_DOMAIN,
    types,
    primaryType: "ReceiveWithAuthorization",
    message: { from: buyer, to: cut, value: price, validAfter: 0n, validBefore, nonce },
  });
  const { v, r, s } = parseSignature(sig);
  return { offerId: String(offerId), affId: String(affId), buyer, value: price.toString(), validAfter: "0", validBefore: validBefore.toString(), salt, v: Number(v), r, s };
}

export function paymentArgs(p: SignedPayment) {
  return [BigInt(p.offerId), BigInt(p.affId), p.buyer, BigInt(p.validAfter), BigInt(p.validBefore), p.salt, p.v, p.r, p.s];
}

export function parsePayment(text: string): SignedPayment {
  const p = JSON.parse(text);
  for (const k of ["offerId", "affId", "buyer", "validBefore", "salt", "v", "r", "s"]) if (p[k] === undefined) throw new Error(`Missing "${k}" in the signed payment`);
  return p;
}
