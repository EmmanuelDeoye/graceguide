/* ============================================
   GraceGuide — functions/prayer.js  (Prayer Wall, 1.9.6+)

   The Prayer Wall lives at prayerWall/{id} (readable by everyone signed in,
   see prayer.rules.json). Who wrote a request is kept apart, at
   prayerWallOwners/{id} — only its writer can read that — so anonymous
   requests stay anonymous. These functions do what the app may not:

   1. onPrayedFor      — someone tapped "I prayed for you": keeps the count and,
                          at 1, 3, 5, 10, 20, 50 and 100 prayers, tells the writer
                          ("12 people have prayed for your request").
   2. onPrayerReported — a report: keeps the count, and hides the request from
                          the wall once 3 different people have reported it.
   3. cleanUpOldPrayers — once a day, removes requests whose 7 days are over.
   ============================================ */

const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');

const REGION = 'europe-west1';
const NOTIFY_AT = [1, 3, 5, 10, 20, 50, 100];
const HIDE_AFTER_REPORTS = 3;

exports.onPrayedFor = functions
  .region(REGION)
  .database.ref('/prayerWall/{id}/prayed/{uid}')
  .onCreate(async (snapshot, context) => {
    const { id, uid } = context.params;
    const db = admin.database();
    const prayedSnap = await db.ref(`prayerWall/${id}/prayed`).once('value');
    const count = prayedSnap.numChildren();
    await db.ref(`prayerWall/${id}/prayedCount`).set(count);

    const owner = (await db.ref(`prayerWallOwners/${id}`).once('value')).val();
    if (!owner || owner === uid || !NOTIFY_AT.includes(count)) return null;

    // A new entry under users/{owner}/notifications: sendPushOnNotification delivers it to their phones.
    await db.ref(`users/${owner}/notifications`).push({
      type: 'prayer_prayed',
      title: count === 1 ? 'Someone prayed for you 🙏' : `${count} people prayed for you 🙏`,
      message: count === 1 ? 'Someone just prayed for your request on the Prayer Wall.' : `${count} people have prayed for your request on the Prayer Wall.`,
      route: 'prayer-wall',
      prayerId: id,
      read: false,
      timestamp: Date.now()
    });
    return null;
  });

exports.onPrayerReported = functions
  .region(REGION)
  .database.ref('/prayerReports/{id}/{uid}')
  .onCreate(async (snapshot, context) => {
    const { id } = context.params;
    const db = admin.database();
    const reports = (await db.ref(`prayerReports/${id}`).once('value')).numChildren();
    const request = db.ref(`prayerWall/${id}`);
    if (!(await request.child('text').once('value')).exists()) return null; // already removed
    await request.update({ reportCount: reports, hidden: reports >= HIDE_AFTER_REPORTS });
    return null;
  });

exports.cleanUpOldPrayers = functions
  .region(REGION)
  .pubsub.schedule('30 2 * * *') // 2:30 AM UTC daily
  .timeZone('UTC')
  .onRun(async () => {
    const db = admin.database();
    const old = await db.ref('prayerWall').orderByChild('expiresAt').endAt(Date.now()).once('value');
    const gone = {};
    const owners = await Promise.all(Object.keys(old.val() || {}).map(async (id) => [id, (await db.ref(`prayerWallOwners/${id}`).once('value')).val()]));
    owners.forEach(([id, owner]) => {
      gone[`prayerWall/${id}`] = null;
      gone[`prayerWallOwners/${id}`] = null;
      gone[`prayerReports/${id}`] = null;
      if (owner) gone[`users/${owner}/myPrayers/${id}`] = null;
    });
    if (Object.keys(gone).length) await db.ref().update(gone);
    console.log('cleanUpOldPrayers: removed', owners.length, 'expired request(s)');
    return null;
  });

/** For account deletion: the paths to clear for everything this person posted on the Prayer Wall. */
exports._prayerPathsFor = async function (uid) {
  const db = admin.database();
  const ids = new Set();
  try { (await db.ref(`users/${uid}/myPrayers`).once('value')).forEach((c) => { ids.add(c.key); }); } catch (e) { /* already gone */ }
  try { (await db.ref('prayerWallOwners').orderByValue().equalTo(uid).once('value')).forEach((c) => { ids.add(c.key); }); } catch (e) { /* no index yet */ }
  const gone = {};
  ids.forEach((id) => { gone[`prayerWall/${id}`] = null; gone[`prayerWallOwners/${id}`] = null; gone[`prayerReports/${id}`] = null; });
  return gone;
};
