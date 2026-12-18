import { allowed } from "../lib/auth";
import { store } from "../lib/store";
import { view } from "../lib/service";
import Preview from "./Preview";
export const dynamic = "force-dynamic";
export default async function Page() {
  if (!(await allowed()))
    return (
      <form action="/api/login" method="post" className="login">
        <h1>NextUp</h1>
        <label>
          Owner password
          <input
            type="password"
            autoComplete="current-password"
            name="password"
            required
          />
        </label>
        <button className="primary">Sign in</button>
      </form>
    );
  return <Preview initial={view(await store())} />;
}
