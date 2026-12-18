import { cookies, headers } from "next/headers";
import { local } from "./store";
import { hash, origin } from "./simkl";
export async function allowed() {
  const host = (await headers()).get("host");
  if (local() && host === new URL(origin()).host) return true;
  const secret = process.env.ADMIN_SECRET;
  return Boolean(
    secret &&
    secret.length >= 32 &&
    (await cookies()).get("session")?.value === hash("owner:" + secret),
  );
}
