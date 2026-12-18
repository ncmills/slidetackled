import { kv } from './_redis.js';
import { json, readBody, clientIp, rateLimit } from './_util.js';
import { planVote } from './_vote_ops.js';

const VALID_MODES = new Set(['archive', 'capstone', 'community']);
const VALID_DIRS = new Set(['up', 'down']);
const MAX_IDX = 5000;  // sanity cap

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });

  let body;
  try { body = await readBody(req); } catch { return json(res, 400, { error: 'bad body' }); }

  const mode = String(body.mode || '');
  const idx = Number(body.idx);
  const dir = String(body.dir || '');

  if (!VALID_MODES.has(mode)) return json(res, 400, { error: 'bad mode' });
  if (!Number.isInteger(idx) || idx < 0 || idx > MAX_IDX) return json(res, 400, { error: 'bad idx' });
  if (!VALID_DIRS.has(dir)) return json(res, 400, { error: 'bad dir' });

  const ip = clientIp(req);
  const ok = await rateLimit(kv, `slidetackled:rl:vote:${ip}:${hourBucket()}`, { limit: 200, windowSec: 3600 });
  if (!ok) return json(res, 429, { error: 'too many votes' });

  // Server does NOT try to dedup by IP (toy site). The client sends `prev`
  // (its localStorage vote for this toast) so a switch can remove the old vote.
  const plan = planVote(body.prev, dir);
  const upKey = `slidetackled:v:up:${mode}:${idx}`;
  const downKey = `slidetackled:v:down:${mode}:${idx}`;
  const idxSet = `slidetackled:voted-idx:${mode}`;

  if (plan.noop) {
    const [up, down] = await Promise.all([kv.get(upKey), kv.get(downKey)]);
    return json(res, 200, { mode, idx, up: Number(up) || 0, down: Number(down) || 0 });
  }

  const ops = [kv.incr(`slidetackled:v:${plan.incr}:${mode}:${idx}`), kv.sadd(idxSet, String(idx))];
  if (plan.decr) {
    const prevKey = `slidetackled:v:${plan.decr}:${mode}:${idx}`;
    ops.push(kv.decr(prevKey).then(n => (Number(n) < 0 ? kv.set(prevKey, 0) : n)));
  }
  await Promise.all(ops);
  const [up, down] = await Promise.all([kv.get(upKey), kv.get(downKey)]);

  return json(res, 200, {
    mode,
    idx,
    up: Number(up) || 0,
    down: Number(down) || 0,
  });
}

function hourBucket() {
  const d = new Date();
  return `${d.getUTCFullYear()}${d.getUTCMonth()}${d.getUTCDate()}${d.getUTCHours()}`;
}
