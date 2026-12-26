// Web push alerts for wickets (bonus).
import * as webpush from 'web-push';

// A subscription is a URL we will later call, so only accept the browser vendors' push services.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|[\w.-]+\.push\.services\.mozilla\.com|[\w.-]+\.notify\.windows\.com|web\.push\.apple\.com)$/;

export function validSubscription(sub) {
  try {
    const url = new URL(sub.endpoint);
    return url.protocol === 'https:' && PUSH_HOSTS.test(url.hostname) && Boolean(sub.keys?.p256dh && sub.keys?.auth);
  } catch {
    return false;
  }
}

export async function createPush(db, contact) {
  // Generated once and kept in the database, so there is nothing to configure.
  const keys = JSON.parse(await db.setting('vapid', () => JSON.stringify(webpush.generateVAPIDKeys())));
  webpush.setVapidDetails(contact, keys.publicKey, keys.privateKey);
  return {
    publicKey: keys.publicKey,
    subscribe: (sub) =>
      db.query('INSERT INTO push_subs VALUES ($1,$2) ON CONFLICT (endpoint) DO UPDATE SET data=$2', [sub.endpoint, JSON.stringify(sub)]),
    async notify(payload) {
      const subs = await db.query('SELECT * FROM push_subs');
      await Promise.all(
        subs.map((s) =>
          webpush.sendNotification(JSON.parse(s.data), JSON.stringify(payload), { TTL: 60 }).catch((e) => {
            if (e.statusCode === 404 || e.statusCode === 410) return db.query('DELETE FROM push_subs WHERE endpoint=$1', [s.endpoint]);
          }),
        ),
      );
    },
  };
}
