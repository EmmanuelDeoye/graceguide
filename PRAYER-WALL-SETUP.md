# GraceGuide 1.9.6: server steps (do these once)

Two new features need small server changes before they work for real: the **Prayer Wall** (Phase 2) and the **Monthly Challenge** (Phase 3).

## 1. Add the database rules (Firebase console)

Without these, the Prayer Wall and the challenge can't load.

1. Open the Firebase console → project **graceguide-8d9f5** → **Realtime Database** → **Rules**.
2. From this folder, copy the blocks inside:
   - `prayer.rules.json`: `prayerWall`, `prayerWallOwners`, `prayerReports`
   - `challenge.rules.json`: `challenges`, `challengeProgress`
3. Paste them inside the big `"rules": { ... }` object, next to the others (for example right after `"spacePosts": { ... },`). Mind the commas between blocks.
4. Click **Publish**.

Do **not** publish `database.rules.json` from this folder. It is an old copy and would break Chats.

## 2. Deploy the Cloud Functions (Prayer Wall alerts)

```powershell
cd "C:\Users\user\Desktop\Claude coding\graceguide"
.\deploy-firebase.ps1
```

That script deploys **functions only**. It adds `onPrayedFor` ("N people prayed for you" alerts), `onPrayerReported` (hides a request after 3 reports) and `cleanUpOldPrayers` (removes requests older than 7 days).

The challenge needs no functions.

## 3. Start the first challenge

Admin dashboard → **Challenge** tab → pick a preset (for example *21 Days in John*) and a start date → **Start challenge**. It appears on everyone's Home a week before it starts and stays 3 days after it ends for catching up.

## 4. Check the numbers (Phase 3 review)

Admin dashboard → **Overview** → **Who comes back**.

1. Write down the numbers the day you upload 1.9.6 (Day 1 return, Came back in week 1, Day 7, Day 30, Active this week and month, Stickiness).
2. Look again after 2 weeks and after 4–5 weeks (Day 30 needs a month of new sign-ups).
3. Also note, in the Challenge tab: how many joined, chapters read together, and finishers.

Small numbers swing a lot: give it a few weeks before judging any single change.

## What's where

- Web: `js/belonging.js` (Prayer Wall, Brethren streaks), `js/challenge.js` (monthly challenge), styles at the end of `css/features.css`, admin `js/admin.js` (Challenge tab, Who comes back).
- Android: `data/PrayerWall.kt`, `data/Challenges.kt`, `ui/screens/PrayerWallScreen.kt`, `ui/screens/ChallengeScreen.kt`.
- Server: `functions/prayer.js`; rules in `prayer.rules.json` and `challenge.rules.json`.
