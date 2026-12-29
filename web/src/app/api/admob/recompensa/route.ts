import { createPublicKey, verify } from "node:crypto";

import { adminClient, UUID } from "@/lib/server";

/**
 * AdMob server-side verification of the rewarded ad: Google calls this when someone finished a video and
 * signs the query. Each verified video gives the user (user_id, set by the app) one more tool download this
 * month (grant_ad_reward, up to 5 a day). Configure it in AdMob → the rewarded unit → Server-side verification:
 * https://calculator.kubbo3d.com/api/admob/recompensa
 */

const KEYS_URL = "https://www.gstatic.com/admob/reward/verifier-keys.json";
/** The rewarded unit of Kubbo3D (Android); other units are ignored. */
const UNITS = new Set(["8334250465"]);

let cache: { at: number; keys: Map<string, string> } | undefined;

async function keys(): Promise<Map<string, string>> {
  if (cache && Date.now() - cache.at < 24 * 3600 * 1000) return cache.keys;
  const response = await fetch(KEYS_URL, { cache: "no-store" });
  if (!response.ok) throw new Error("keys");
  const body = (await response.json()) as { keys: { keyId: number | string; pem: string }[] };
  cache = { at: Date.now(), keys: new Map(body.keys.map((key) => [String(key.keyId), key.pem])) };
  return cache.keys;
}

export async function GET(request: Request) {
  if (!process.env.SUPABASE_SECRET_KEY || !process.env.PB_SUPABASE_URL) return new Response("not configured", { status: 503 });
  const query = new URL(request.url).search.slice(1);
  // Google signs everything before "&signature=" and puts signature and key_id last.
  const cut = query.indexOf("&signature=");
  if (cut < 0) return new Response("bad request", { status: 400 });
  const message = query.slice(0, cut);
  const params = new URLSearchParams(query);
  const signature = params.get("signature") ?? "";
  const keyId = params.get("key_id") ?? "";

  let pem: string | undefined;
  try {
    pem = (await keys()).get(keyId);
    if (!pem) {
      cache = undefined; // Google rotated its keys: read them again once.
      pem = (await keys()).get(keyId);
    }
  } catch {
    return new Response("keys unavailable", { status: 503 });
  }
  if (!pem) return new Response("unknown key", { status: 400 });

  const valid = verify(
    "sha256",
    Buffer.from(message),
    { key: createPublicKey(pem), dsaEncoding: "der" },
    Buffer.from(signature.replace(/-/g, "+").replace(/_/g, "/"), "base64"),
  );
  if (!valid) return new Response("bad signature", { status: 400 });

  const unit = params.get("ad_unit") ?? "";
  const user = params.get("user_id") ?? "";
  const transaction = params.get("transaction_id") ?? "";
  // AdMob's console sends a test call without a user: answer OK so the URL can be saved.
  if (!user) return new Response("ok");
  if (![...UNITS].some((id) => unit.endsWith(id)) || !UUID.test(user) || !transaction) return new Response("ignored");

  const { error } = await adminClient().rpc("grant_ad_reward", { p_user: user, p_transaction: transaction.slice(0, 200) });
  if (error) {
    console.error("AdMob recompensa:", error.message);
    return new Response("retry", { status: 500 });
  }
  return new Response("ok");
}
