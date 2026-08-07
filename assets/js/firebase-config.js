/**
 * firebase-config.js
 *
 * Initializes the Firebase app and provides global references to
 * Firebase Authentication and Firestore Database for the FitForce AI web app.
 *
 * This file expects the Firebase SDK (compat versions) to be loaded
 * via CDN <script> tags BEFORE this file in every HTML page.
 * Example:
 *   <script src="https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js"></script>
 *   <script src="https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js"></script>
 *   <script src="https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-compat.js"></script>
 *   <script src="assets/js/firebase-config.js"></script>
 *
 * INSTRUCTIONS:
 *   1. Go to the Firebase Console: https://console.firebase.google.com/
 *   2. Select your project (or create a new one for FitForce AI).
 *   3. Navigate to Project Settings (gear icon > Project settings).
 *   4. Under "Your apps", register a web app (</> icon) if you haven't already.
 *   5. Copy the firebaseConfig object from the Firebase console and paste it
 *      below, replacing every placeholder value in the object.
 *   6. Enable Email/Password sign-in in the Firebase Console:
 *      Authentication > Sign-in method > Native providers > Email/Password (Enable).
 *   7. Create a Firestore Database (Database > Firestore) in the same region.
 *      Set security rules appropriately (start in test mode for development).
 *   8. The "coaches" collection is created automatically on first signup —
 *      no manual setup required, but you may want to secure it with rules.
 */

// ============================================================================
// BEGIN FIREBASE CONFIGURATION — REPLACE BELOW WITH YOUR ACTUAL VALUES
// ============================================================================
const firebaseConfig = {
  apiKey: "AIzaSyBEYRJsSDIj2F1TuE5llqlPzcGiSme6GbE",
  authDomain: "fir-model-524ed.firebaseapp.com",
  databaseURL: "https://fir-model-524ed-default-rtdb.firebaseio.com",
  projectId: "fir-model-524ed",
  storageBucket: "fir-model-524ed.firebasestorage.app",
  messagingSenderId: "86939818689",
  appId: "1:86939818689:web:0a69168817653bc4a8d240",
  measurementId: "G-C8JV1Y31JG"
};
// ============================================================================
// END FIREBASE CONFIGURATION
// ============================================================================

// Initialize Firebase with the config above.
// The global `firebase` object comes from the compat SDK loaded via CDN.
try {
    firebase.initializeApp(firebaseConfig);
    // Export references for other scripts (auth.js, dashboard, etc.)
    window.db = firebase.firestore();
    window.auth = firebase.auth();
    // Global so auth.js can access without import/export in plain script tags
    window.firebase = firebase;

    console.log("[FitForce AI] Firebase initialized successfully.");
} catch (e) {
    console.error("[FitForce AI] Firebase initialization error:", e);
}
