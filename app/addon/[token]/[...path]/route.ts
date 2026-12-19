import { after } from "next/server";
import { manifest, meta, kinds } from "../../../../lib/rank";
import { store } from "../../../../lib/store";
import { refresh, rows } from "../../../../lib/service";
import { origin } from "../../../../lib/simkl";
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "private, no-store",
};
export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      ...headers,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}
export async function GET(
  req: Request,
  { params }: { params: Promise<{ token: string; path: string[] }> },
) {
  const { token, path } = await params;
  const missing = () => new Response(null, { status: 404, headers });
  if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) return missing();
  const s = await store();
  if (token !== s.install) return missing();
  if (path.join("/") === "manifest.json")
    return Response.json(
      {
        ...manifest,
        name: s.stamp ? "NextUp" : "NextUp · Sample",
        logo: origin() + "/logo.png",
      },
      { headers },
    );
  const kind = kinds.find(
    (k) => path.join("/") === "catalog/" + k + "/nextup-" + k + ".json",
  );
  if (!kind) return missing();
  if (s.grant && s.stamp && Date.now() - s.checked > 1800000)
    after(async () => {
      await refresh("check");
    });
  return Response.json({ metas: rows(s)[kind].map(meta) }, { headers });
}
