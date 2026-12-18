import postgres from "postgres";
import { mkdir, readFile, rename, writeFile, rmdir } from "node:fs/promises";
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { random, origin, type Grant } from "./simkl";
import { example } from "./sample";
import type { Selection } from "./models";
import { rank, type Title, type Watched, type Preferences } from "./rank";
export interface State extends Preferences {
  selection?: Selection | null;
  pool: Title[];
  history: Watched[];
  install: string;
  checked: number;
  stamp?: string;
  grant?: Grant;
  pending?: { state: string; verifier: string; expires: number };
  job?: { id: string; until: number };
  error?: string;
  rotation: string[];
  boosts: Record<string, number>;
  feedbackAt?: Record<string, number>;
  reasons?: Record<string, string>;
  discoveries?: Record<string, boolean>;
  spend?: { month: string; reserved: number };
  lastAI?: string;
  aiStatus?: string;
  generated?: number;
  snapshot?: ReturnType<typeof rank>;
}
function commit(state: State, key: Buffer) {
  state.snapshot = rank(
    state.pool,
    state.history,
    state,
    Date.now(),
    state.boosts,
    state.rotation,
    state.reasons,
    state.discoveries,
  );
  return seal(state, key);
}
export function empty(): State {
  return {
    ...example(),
    anime: true,
    feedback: {},
    install: random(),
    checked: 0,
    rotation: [],
    boosts: {},
  };
}
export const local = () =>
  !process.env.VERCEL &&
  /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin());
const dir = process.env.NEXTUP_DIR || ".nextup";
async function secret() {
  const key = process.env.STATE_KEY;
  if (key && Buffer.from(key, "base64").length === 32)
    return Buffer.from(key, "base64");
  if (!local() || key || process.env.DATABASE_URL)
    throw Error("Configure STATE_KEY");
  await mkdir(dir, { recursive: true });
  try {
    await writeFile(dir + "/key", randomBytes(32), { flag: "wx", mode: 0o600 });
  } catch (e: any) {
    if (e.code !== "EEXIST") throw e;
  }
  return readFile(dir + "/key");
}
export function seal(state: State, key: Buffer) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key, iv);
  const payload = Buffer.concat([
    cipher.update(JSON.stringify(state)),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), payload]).toString("base64");
}
export function open(value: string, key: Buffer): State {
  const raw = Buffer.from(value, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  cipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]).toString(),
  );
}
let db: ReturnType<typeof postgres> | undefined;
async function initTable(
  sql: ReturnType<typeof postgres>,
  key: Buffer,
) {
  await sql`CREATE TABLE IF NOT EXISTS nextup_state(owner text primary key,payload text not null)`;
  await sql`INSERT INTO nextup_state VALUES('owner',${commit(empty(), key)}) ON CONFLICT DO NOTHING`;
}
type Edit = (s: State) => void;
export async function store(edit?: Edit): Promise<State> {
  const key = await secret();
  if (process.env.DATABASE_URL) {
    const sql = (db ??= postgres(process.env.DATABASE_URL, {
      max: 3,
      prepare: false,
      idle_timeout: 20,
    }));
    if (!edit) {
      try {
        const rows =
          await sql`SELECT payload FROM nextup_state WHERE owner='owner'`;
        if (rows[0]) return open(rows[0].payload, key);
      } catch (e: any) {
        if (e?.code !== "42P01") throw e;
      }
      await initTable(sql, key);
      const rows =
        await sql`SELECT payload FROM nextup_state WHERE owner='owner'`;
      return open(rows[0].payload, key);
    }
    const runTx = () =>
      sql.begin(async (tx) => {
        const rows =
          await tx`SELECT payload FROM nextup_state WHERE owner='owner' FOR UPDATE`;
        if (!rows[0]) return null;
        const s = open(rows[0].payload, key);
        edit(s);
        await tx`UPDATE nextup_state SET payload=${commit(s, key)} WHERE owner='owner'`;
        return s;
      });
    try {
      const updated = await runTx();
      if (updated) return updated;
    } catch (e: any) {
      if (e?.code !== "42P01") throw e;
    }
    await initTable(sql, key);
    const updated = await runTx();
    if (!updated) throw Error("State row missing");
    return updated;
  }
  if (!local()) throw Error("Configure DATABASE_URL");
  const file = dir + "/state";
  await mkdir(dir, { recursive: true });
  for (let i = 0; ; i++) {
    try {
      await mkdir(dir + "/lock");
      break;
    } catch (e: any) {
      if (e.code !== "EEXIST" || i > 150) throw e;
      await new Promise((r) => setTimeout(r, 20));
    }
  }
  try {
    let s: State;
    let create = false;
    try {
      s = open(await readFile(file, "utf8"), key);
    } catch (e: any) {
      if (e.code !== "ENOENT") throw e;
      s = empty();
      create = true;
    }
    if (edit || create || !s.snapshot) {
      edit?.(s);
      await writeFile(file + ".tmp", commit(s, key), { mode: 0o600 });
      await rename(file + ".tmp", file);
    }
    return s;
  } finally {
    await rmdir(dir + "/lock");
  }
}
