// src/firebase.js
// Firebase est déjà dans package.json : "firebase": "^12.13.0"
// Configure ici avec tes clés Firebase Console > Project Settings > Your apps
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider } from 'firebase/auth';

const firebaseConfig = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  databaseURL:       import.meta.env.VITE_FIREBASE_DATABASE_URL,
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
};

const app = initializeApp(firebaseConfig);

// Émulateurs Firebase (tests de bout en bout, dev local) : activés seulement
// si VITE_FIREBASE_EMULATORS=true au build. Jamais défini sur Vercel.
const USE_EMULATORS = import.meta.env.VITE_FIREBASE_EMULATORS === 'true';
const EMULATOR_HOST = import.meta.env.VITE_FIREBASE_EMULATOR_HOST || '127.0.0.1';

export const auth = getAuth(app);
if (USE_EMULATORS) connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9099`, { disableWarnings: true });
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export default app;

// ── Base temps réel (multijoueur seulement) ───────────────────────
// Chargée à la première demande, pas au démarrage : le module Firebase
// Database pèse ~125 ko. Il sert au multijoueur et à la présence des amis,
// chargé une fois connecté (voir utils/presence.js).
let rtdbPromise = null;

/** @returns {Promise<{ db, ref, onValue, set, onDisconnect, serverTimestamp }>} */
export function getRtdb() {
  if (!rtdbPromise) {
    rtdbPromise = import('firebase/database')
      .then(({ getDatabase, connectDatabaseEmulator, ref, onValue, set, onDisconnect, serverTimestamp }) => {
        const db = getDatabase(app);
        if (USE_EMULATORS) connectDatabaseEmulator(db, EMULATOR_HOST, 9000);
        return {
          db, ref, onValue,
          // Présence (lot 4) : seule écriture faite par le navigateur, sous son propre uid
          set, onDisconnect, serverTimestamp,
        };
      })
      .catch((err) => {
        rtdbPromise = null;   // nouvel essai possible au prochain appel
        throw err;
      });
  }
  return rtdbPromise;
}
