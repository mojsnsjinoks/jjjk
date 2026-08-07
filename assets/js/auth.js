/**
 * auth.js
 *
 * Core authentication logic for FitForce AI.
 *
 * This file is included on login.html and signup.html (and optionally
 * dashboard.html for logout). It provides:
 *   - Form submission handling for signup and login
 *   - Firebase Authentication (create user, sign in)
 *   - Firestore document creation for new coaches
 *   - Status checking ("pending" vs "active") with appropriate messaging
 *   - Loading states, error messages, and redirect logic
 *
 * Dependencies (must be loaded BEFORE this script):
 *   - Firebase compat SDK (app, auth, firestore) via CDN
 *   - assets/js/firebase-config.js (initializes Firebase)
 *   - assets/css/styles.css (loading spinner, error message styles)
 *
 * Usage: Just include this script on any page with an auth form.
 *        It auto-detects which form is present and wires up handlers.
 */

// ---------------------------------------------------------------------------
// Firebase Auth error code → friendly message mapping
// ---------------------------------------------------------------------------
const FIREBASE_ERRORS = {
    'auth/email-already-in-use':   'This email is already registered. Please log in instead.',
    'auth/invalid-email':          'Please enter a valid email address.',
    'auth/weak-password':          'Your password is too weak. Please use at least 6 characters.',
    'auth/user-not-found':         'No account found with this email address.',
    'auth/wrong-password':         'Incorrect password. Please try again.',
    'auth/invalid-credential':     'Incorrect email or password.',
    'auth/too-many-requests':      'Too many failed attempts. Please try again later.',
    'auth/network-request-failed': 'Network error. Please check your connection and try again.',
    'auth/internal-error':         'Something went wrong. Please try again.',
    'auth/missing-phone-number':   'Please enter a phone number.',
    'auth/invalid-phone-number':   'Please enter a valid phone number.',
};

function getFriendlyError(error) {
    return FIREBASE_ERRORS[error.code] || error.message || 'Something went wrong. Please try again.';
}

// ---------------------------------------------------------------------------
// UI helpers — error / success messages
// ---------------------------------------------------------------------------
function showError(message) {
    const el = document.getElementById('error-message');
    if (el) {
        el.textContent = message;
        el.style.display = 'block';
    }
}

function hideError() {
    const el = document.getElementById('error-message');
    if (el) el.style.display = 'none';
}

function showSuccess(message) {
    const el = document.getElementById('success-message');
    if (el) {
        el.textContent = message;
        el.style.display = 'block';
    }
}

function hideSuccess() {
    const el = document.getElementById('success-message');
    if (el) el.style.display = 'none';
}

// ---------------------------------------------------------------------------
// UI helpers — loading state on the submit button
// ---------------------------------------------------------------------------
function showLoading() {
    const btn      = document.getElementById('submit-btn');
    const btnText  = btn && btn.querySelector('.btn-text');
    const btnLoading = btn && btn.querySelector('.btn-loading');
    if (btnText)    btnText.style.display = 'none';
    if (btnLoading) btnLoading.style.display = 'flex';
    if (btn)        btn.disabled = true;
}

function hideLoading() {
    const btn      = document.getElementById('submit-btn');
    const btnText  = btn && btn.querySelector('.btn-text');
    const btnLoading = btn && btn.querySelector('.btn-loading');
    if (btnText)    btnText.style.display = 'inline-block';
    if (btnLoading) btnLoading.style.display = 'none';
    if (btn)        btn.disabled = false;
}

// ---------------------------------------------------------------------------
// Signup — create Firebase Auth user + Firestore coach document
// ---------------------------------------------------------------------------
async function handleSignup(e) {
    e.preventDefault();

    hideError();
    hideSuccess();

    const name            = document.getElementById('name').value.trim();
    const email           = document.getElementById('email').value.trim();
    const phone           = document.getElementById('phone').value.trim();
    const password        = document.getElementById('password').value;
    const confirmPassword = document.getElementById('confirm-password').value;

    // --- Client-side validation ---
    if (!name || !email || !phone || !password || !confirmPassword) {
        showError('Please fill in all fields.');
        return;
    }

    if (password !== confirmPassword) {
        showError('Passwords do not match.');
        return;
    }

    if (password.length < 6) {
        showError('Password must be at least 6 characters long.');
        return;
    }

    showLoading();

    try {
        // 1 — Create the Firebase Authentication user (Email/Password provider)
        const userCredential = await firebase.auth().createUserWithEmailAndPassword(email, password);
        const user = userCredential.user;

        // 2 — Save a "pending" coach profile to Firestore.
        //     The document ID is the user's UID so we can look it up easily on login.
        await db.collection('coaches').doc(user.uid).set({
            name:     name,
            email:    email,
            phone:    phone,
            status:   'pending',            // Admin must flip to "active" to grant access
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        // 3 — Redirect to login with a success flag
        window.location.href = 'login.html?registered=true';

    } catch (error) {
        showError(getFriendlyError(error));
    } finally {
        hideLoading();
    }
}

// ---------------------------------------------------------------------------
// Login — sign in with Email/Password, then check coach status
// ---------------------------------------------------------------------------
async function handleLogin(e) {
    e.preventDefault();

    hideError();
    hideSuccess();

    const email    = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    if (!email || !password) {
        showError('Please enter both email and password.');
        return;
    }

    showLoading();

    try {
        const userCredential = await firebase.auth().signInWithEmailAndPassword(email, password);
        const user = userCredential.user;

        await checkCoachStatus(user);

    } catch (error) {
        showError(getFriendlyError(error));
    } finally {
        hideLoading();
    }
}

// ---------------------------------------------------------------------------
// Check the coach's Firestore "status" field and act accordingly
//   - "pending" → show awaiting-activation message
//   - "active"  → redirect to dashboard.html
//   - missing   → show error
// ---------------------------------------------------------------------------
async function checkCoachStatus(user) {
    try {
        const doc = await db.collection('coaches').doc(user.uid).get();

        if (!doc.exists) {
            showError('Coach profile not found. Please contact support.');
            return;
        }

        const coachData = doc.data();

        if (coachData.status === 'pending') {
            showError('Your account is awaiting activation.');
            return;
        }

        if (coachData.status === 'suspended') {
            showError('Your account has been suspended. Please contact your administrator.');
            return;
        }

        if (coachData.status === 'active') {
            window.location.href = 'dashboard.html';
        }

    } catch (error) {
        showError('Failed to check account status. Please try again.');
    }
}

// ---------------------------------------------------------------------------
// Logout — sign out of Firebase Auth and return to login page
// ---------------------------------------------------------------------------
function logout() {
    firebase.auth().signOut().then(() => {
        window.location.href = 'login.html';
    }).catch((error) => {
        console.error('[FitForce AI] Logout error:', error);
    });
}

// ---------------------------------------------------------------------------
// Page initialization — runs when the DOM is ready
// ---------------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
    // --- Wire up the signup form if present ---
    const signupForm = document.getElementById('signup-form');
    if (signupForm) {
        signupForm.addEventListener('submit', handleSignup);
    }

    // --- Wire up the login form if present ---
    const loginForm = document.getElementById('login-form');
    if (loginForm) {
        loginForm.addEventListener('submit', handleLogin);

        // If redirected from signup, show a success message
        const params = new URLSearchParams(window.location.search);
        if (params.get('registered') === 'true') {
            showSuccess('Account request submitted! Please wait for admin approval, then log in.');
        }
    }

    // --- If user is already logged in on the login page, check status and redirect ---
    const isLoginPage = !!document.getElementById('login-form');
    if (isLoginPage) {
        firebase.auth().onAuthStateChanged((user) => {
            if (user) {
                checkCoachStatus(user);
            }
        });
    }
});
