import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { store, empty } from "../../../lib/store";
import { allowed } from "../../../lib/auth";
import { exchange, authorize, random, hash, origin } from "../../../lib/simkl";
import {
  view,
  refresh,
  applySelection,
  rerankNow,
} from "../../../lib/service";
import { getKey, listModels, provider, ModelError } from "../../../lib/models";
export const maxDuration = 300;
type Context = { params: Promise<{ action: string }> };
const deny = () => new Response("Access denied", { status: 403 });
const home = () => NextResponse.redirect(origin() + "/", 303);
const options = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: origin().startsWith("https:"),
  path: "/",
};
export async function GET(req: NextRequest, { params }: Context) {
  const { action } = await params;
  if (action === "daily") {
    if (
      !process.env.CRON_SECRET ||
      req.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
    )
      return deny();
    const state = await refresh("daily");
    return Response.json(
      { ok: !state.error },
      { status: state.error ? 502 : 200 },
    );
  }
  if (!(await allowed())) return deny();
  if (action === "callback") {
    const state = req.nextUrl.searchParams.get("state");
    const code = req.nextUrl.searchParams.get("code");
    const jar = await cookies();
    if (!state || jar.get("oauth")?.value !== hash(state)) return deny();
    jar.delete("oauth");
    let verifier = "";
    await store((x) => {
      if (x.pending?.state === state && x.pending.expires > Date.now()) {
        verifier = x.pending.verifier;
        x.pending = undefined;
      }
    });
    if (!verifier) return deny();
    if (!code) return home();
    try {
      const grant = await exchange({ code, code_verifier: verifier });
      await store((x) => {
        const prev = x.anime;
        const spend = x.spend;
        const selection = x.selection;
        for (const k of Object.keys(x)) Reflect.deleteProperty(x, k);
        Object.assign(x, empty(), { grant, anime: prev, spend, selection });
      });
      await refresh("initial");
    } catch {
      await store((x) => {
        x.error = "Connection failed. Check your SIMKL app and callback URL.";
      });
    }
    return home();
  }
  return deny();
}
export async function POST(req: NextRequest, { params }: Context) {
  if (req.headers.get("origin") !== origin()) return deny();
  const { action } = await params;
  if (action === "login") {
    const secret = process.env.ADMIN_SECRET;
    if (
      !secret ||
      secret.length < 32 ||
      (await req.formData()).get("password") !== secret
    )
      return deny();
    (await cookies()).set("session", hash("owner:" + secret), {
      ...options,
      maxAge: 604800,
    });
    return home();
  }
  if (!(await allowed())) return deny();
  if (action === "models" || action === "choose-model") {
    try {
      const input = await req.json();
      if (action === "choose-model" && input.provider === "local")
        return Response.json(view(await applySelection(null)));
      const vendor = input.provider;
      if (!provider(vendor)) return deny();
      const state = await store();
      const entered = typeof input.key === "string" ? input.key.trim() : "";
      const key = entered || getKey(state, vendor) || "";
      const options = await listModels(vendor, key);
      if (action === "models") return Response.json({ options });
      const choice = options.find((o) => o.id === input.model);
      if (!choice) throw new ModelError("Choose an available model.");
      const savedKey =
        entered ||
        (state.selection?.provider === vendor
          ? state.selection.key
          : undefined);
      const updated = await applySelection({
        provider: vendor,
        model: choice.id,
        key: savedKey,
        rate: choice.rate,
        pricedAt: Date.now(),
      });
      return Response.json(view(updated));
    } catch (error) {
      return Response.json(
        {
          message:
            error instanceof ModelError
              ? error.message
              : "Could not reach the provider. Please try again.",
        },
        { status: 400 },
      );
    }
  }
  if (action === "connect") {
    const state = random(),
      verifier = random();
    const s = await store((x) => {
      x.pending = { state, verifier, expires: Date.now() + 600000 };
    });
    if (!view(s).configured) return deny();
    (await cookies()).set("oauth", hash(state), { ...options, maxAge: 600 });
    return NextResponse.redirect(authorize(state, verifier), 303);
  }
  if (action === "refresh") return Response.json(view(await refresh("manual")));
  if (action === "rerank") {
    try {
      return Response.json(view(await rerankNow()));
    } catch (error) {
      return Response.json(
        {
          message:
            error instanceof ModelError
              ? error.message
              : "Could not refresh AI picks. Please try again.",
        },
        { status: 400 },
      );
    }
  }
  if (action !== "edit") return deny();
  const data = await req.json();
  const s = await store((x) => {
    if (data.action === "anime" && typeof data.value === "boolean")
      x.anime = data.value;
    if (data.action === "rotate") x.install = random();
    if (data.action === "clear-all-hidden") {
      for (const [id, val] of Object.entries(x.feedback)) {
        if (val === "hide") {
          delete x.feedback[id];
          if (x.feedbackAt) delete x.feedbackAt[id];
        }
      }
    }
    if (data.action === "clear-all-liked") {
      for (const [id, val] of Object.entries(x.feedback)) {
        if (val === "like") {
          delete x.feedback[id];
          if (x.feedbackAt) delete x.feedbackAt[id];
        }
      }
    }
    if (data.action === "disconnect") {
      const spend = x.spend;
      for (const k of Object.keys(x)) Reflect.deleteProperty(x, k);
      Object.assign(x, empty(), { spend });
    }
    if (typeof data.id !== "string" || !/^tt\d{7,10}$/.test(data.id)) return;
    if (data.action === "clear") {
      delete x.feedback[data.id];
      if (x.feedbackAt) delete x.feedbackAt[data.id];
    }
    if (
      (data.action === "like" || data.action === "hide") &&
      x.pool.some((t) => t.id === data.id)
    ) {
      x.feedback[data.id] = data.action;
      x.feedbackAt ??= {};
      x.feedbackAt[data.id] = Date.now();
    }
  });
  return Response.json(view(s));
}
