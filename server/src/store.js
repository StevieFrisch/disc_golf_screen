/* Tiny key/value store on top of D1 (table kv, see schema.sql). Values are JSON. */

export async function getValue(env, key) {
  const row = await env.DB.prepare("SELECT value FROM kv WHERE key = ?").bind(key).first();
  return row ? JSON.parse(row.value) : null;
}

export async function putValue(env, key, value) {
  await env.DB.prepare(
    "INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
  ).bind(key, JSON.stringify(value), new Date().toISOString()).run();
}

export async function deleteValue(env, key) {
  await env.DB.prepare("DELETE FROM kv WHERE key = ?").bind(key).run();
}
