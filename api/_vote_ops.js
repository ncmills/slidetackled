// Pure planning for a vote POST. A switch (prev = other side) must remove the
// old vote and add the new one; a repeat on the same side is a no-op.

export function planVote(prev, dir) {
  const p = prev === 'up' || prev === 'down' ? prev : null;
  if (p === dir) return { noop: true, incr: null, decr: null };
  return { noop: false, incr: dir, decr: p };
}
