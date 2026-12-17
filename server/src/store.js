/* Tiny key/value store on top of D1 (table kv, see schema.sql). Values are JSON. */

/*
 * A board check-in reads the same values several times (2026-12-17: about 0.45 s of database round trips
 * before the board got its answer). withCache(env) gives one request its own cache: prefetch(env, keys)
 * reads many keys in one query, getValue answers from the cache when it can, putValue and deleteValue
 * keep it in step. Values are kept as their JSON text, so a caller changing what it got changes nothing.
 */
export function withCache(env) {
  return env && env.__kv ? env : { ...env, __kv: new Map() };
}

export async function prefetch(env, keys) {
  if (!env.__kv) return;
  const want = [...new Set(keys)].filter((k) => !env.__kv.has(k));
  if (!want.length) return;
  const res = await env.DB.prepare("SELECT key, value FROM kv WHERE key IN (" + want.map(() => "?").join(", ") + ")").bind(...want).all();
  const found = new Map(((res && res.results) || []).map((r) => [r.key, r.value]));
  for (const k of want) env.__kv.set(k, found.has(k) ? found.get(k) : null);
}

export async function getValue(env, key) {
  if (env.__kv && env.__kv.has(key)) {
    const raw = env.__kv.get(key);
    return raw === null ? null : JSON.parse(raw);
  }
  const row = await env.DB.prepare("SELECT value FROM kv WHERE key = ?").bind(key).first();
  if (env.__kv) env.__kv.set(key, row ? row.value : null);
  return row ? JSON.parse(row.value) : null;
}

export async function putValue(env, key, value) {
  await env.DB.prepare(
    "INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
  ).bind(key, JSON.stringify(value), new Date().toISOString()).run();
  if (env.__kv) env.__kv.set(key, JSON.stringify(value));
}

export async function deleteValue(env, key) {
  await env.DB.prepare("DELETE FROM kv WHERE key = ?").bind(key).run();
  if (env.__kv) env.__kv.set(key, null);
}
