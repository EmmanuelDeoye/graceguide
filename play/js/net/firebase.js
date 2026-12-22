// Firebase for GraceGuide Play: the same project and accounts as GraceGuide (same site, so a
// player signed in on GraceGuide is signed in here too). Uses the compat SDK loaded in index.html.
const firebaseConfig = {
  apiKey: 'AIzaSyAYyIEAlJD8FgeE2bv73fWwKbpsDPuiB84',
  authDomain: 'graceguide-8d9f5.firebaseapp.com',
  databaseURL: 'https://graceguide-8d9f5-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'graceguide-8d9f5',
  storageBucket: 'graceguide-8d9f5.firebasestorage.app',
  messagingSenderId: '859988308746',
  appId: '1:859988308746:web:f68879be9f0d967b9040f3',
};

const fb = window.firebase;
if (!fb.apps.length) fb.initializeApp(firebaseConfig);
export const auth = fb.auth();
export const db = fb.database();
export const ServerValue = fb.database.ServerValue;

let current = null;
const listeners = new Set();
let profileName = null;

auth.onAuthStateChanged(async user => {
  current = user;
  profileName = null;
  if (user) {
    try {
      const snap = await db.ref(`publicProfiles/${user.uid}/username`).once('value');
      profileName = snap.val();
    } catch { /* offline: fall back below */ }
  }
  listeners.forEach(fn => fn(user));
});

export function onUser(fn) { listeners.add(fn); fn(current); return () => listeners.delete(fn); }
export function user() { return current; }
export function displayName() {
  if (!current) return 'Guest';
  return profileName || current.displayName || (current.email ? current.email.split('@')[0] : 'Player');
}

/** True inside the GraceGuide Play Android app (a shell around this page). */
export const inAndroidApp = () => !!(window.GGNative && typeof window.GGNative.googleSignIn === 'function');

export async function signInWithGoogle() {
  // Google doesn't allow its sign-in page inside apps' web views: the Android app signs in with the
  // phone's Google account and hands us the token.
  if (inAndroidApp()) {
    const idToken = await new Promise((resolve, reject) => {
      window.ggNativeGoogle = (token, error) => {
        window.ggNativeGoogle = null;
        if (token) resolve(token);
        else { const e = new Error(error || 'Google sign-in failed'); e.code = error === 'cancelled' ? 'auth/popup-closed-by-user' : 'auth/native-failed'; reject(e); }
      };
      window.GGNative.googleSignIn();
    });
    return auth.signInWithCredential(fb.auth.GoogleAuthProvider.credential(idToken));
  }
  const provider = new fb.auth.GoogleAuthProvider();
  return auth.signInWithPopup(provider);
}
export async function signInWithEmail(email, password) { return auth.signInWithEmailAndPassword(email, password); }
export async function signOut() { return auth.signOut(); }

/** Server time offset, so timers agree across players. */
let offset = 0;
db.ref('.info/serverTimeOffset').on('value', s => { offset = s.val() || 0; });
export const serverNow = () => Date.now() + offset;
