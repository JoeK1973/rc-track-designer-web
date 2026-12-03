// Short-lived TURN relay credentials, so players on networks that block direct
// connections can still race. The provider's secret stays on the server.
//
// Set ONE of these in Vercel (Project → Settings → Environment Variables):
//   Cloudflare:  CLOUDFLARE_TURN_KEY_ID, CLOUDFLARE_TURN_API_TOKEN
//   Metered:     METERED_DOMAIN (e.g. yourapp.metered.live), METERED_API_KEY
// With neither set this returns no servers and players connect directly only.

type IceServer = { urls: string | string[]; username?: string; credential?: string };

async function cloudflare(keyId: string, token: string): Promise<IceServer[]> {
  const response = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 6 * 60 * 60 }),
      cache: "no-store",
    }
  );
  if (!response.ok) throw new Error(`Cloudflare TURN ${response.status}`);
  const data = (await response.json()) as { iceServers?: IceServer | IceServer[] };
  const servers = data.iceServers ?? [];
  return Array.isArray(servers) ? servers : [servers];
}

async function metered(domain: string, apiKey: string): Promise<IceServer[]> {
  const response = await fetch(
    `https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`,
    { cache: "no-store" }
  );
  if (!response.ok) throw new Error(`Metered TURN ${response.status}`);
  return (await response.json()) as IceServer[];
}

export async function GET() {
  const env = process.env;
  let iceServers: IceServer[] = [];
  let error = "";
  try {
    if (env.CLOUDFLARE_TURN_KEY_ID && env.CLOUDFLARE_TURN_API_TOKEN) {
      iceServers = await cloudflare(env.CLOUDFLARE_TURN_KEY_ID, env.CLOUDFLARE_TURN_API_TOKEN);
    } else if (env.METERED_DOMAIN && env.METERED_API_KEY) {
      iceServers = await metered(env.METERED_DOMAIN, env.METERED_API_KEY);
    }
  } catch (reason) {
    error = reason instanceof Error ? reason.message : String(reason);
    console.error("TURN credentials failed:", error);
  }
  return Response.json(
    { iceServers, relay: iceServers.length > 0, error: error || undefined },
    { headers: { "Cache-Control": "no-store" } }
  );
}
