// Три інтервали опитування плюс запас на мережу й кеш проксі.
const feeds = [
  ['alerts', 'Тривоги', 45000],
  ['tracks', 'Цілі', 30000],
  ['ballistic', 'Балістика / МіГ', 80000],
];

export function freshness(state, now, online) {
  const rows = feeds.map(([key, name, limit]) => {
    const item = state[key];
    const at = item?.hasData && Number.isFinite(item.fetchedAt) ? item.fetchedAt : null;
    let status = 'live';
    if (!online || item?.connection === 'offline' || item?.error) status = 'offline';
    else if (!item?.hasData) status = 'connecting';
    else if (item.paused) status = 'paused';
    else if (!at || item.stale || item.connection === 'stale' || now - at > limit || at - now > 30000) status = 'stale';
    return { key, name, at, status };
  });
  const connection = rows.every(r => r.status === 'offline') ? 'offline'
    : rows.some(r => ['offline', 'paused', 'stale'].includes(r.status)) ? 'stale'
    : rows.some(r => r.status === 'connecting') ? 'connecting' : 'live';
  return { connection, rows };
}
