/**
 * client-form.js
 *
 * Logic for the public, client-facing intake form page (client-form.html).
 *
 * Flow:
 *   1. Reads the "id" query parameter from the URL. This is the clientFormId
 *      (a UUID) that was generated when the coach clicked "Add Client" on the
 *      dashboard.
 *   2. Queries the Firestore "clients" collection WHERE clientFormId == id.
 *      (Requires a Firestore index on the clientFormId field.)
 *   3. If no matching document → shows "invalid or expired" message.
 *   4. If status is not "pending_form" → shows "already submitted" message.
 *   5. Otherwise → renders the intake form.
 *   6. On form submit → validates all required fields, updates the Firestore
 *      document with the form data, sets status to "form_submitted",
 *      sets subscriptionStartDate to a server timestamp, and shows a
 *      thank-you confirmation.
 *
 * Dependencies (loaded BEFORE this script on the page):
 *   1. Firebase compat SDK (app, auth, firestore) via CDN
 *   2. assets/js/firebase-config.js  — initializes Firebase, sets window.firebase, window.db
 *   3. assets/css/styles.css         — form, table, modal, toast styles
 *
 * NOTE: Authentication is NOT required on this page. The clientFormId UUID
 *       in the URL is the only credential needed.
 */

// ---------------------------------------------------------------------------
// Holds the Firestore document ID of the current client (set after lookup).
// Used for the final update operation.
// ---------------------------------------------------------------------------
let currentClientId = null;

// ---------------------------------------------------------------------------
// Firebase Auth error code → friendly message mapping
// ---------------------------------------------------------------------------
const FIREBASE_ERRORS = {
    'auth/network-request-failed': 'Network error. Please check your connection and try again.',
    'auth/internal-error':         'Something went wrong. Please try again.',
    'permission-denied':           'You do not have permission to access this resource.',
    'unavailable':                 'Service temporarily unavailable. Please try again later.',
};

function getFriendlyError(error) {
    // Firestore errors use the error.code property (e.g. "permission-denied")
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
// UI helpers — loading overlay (shown during client lookup)
// ---------------------------------------------------------------------------
function showLoadingOverlay() {
    const overlay = document.getElementById('form-loading');
    const content = document.getElementById('form-content');
    if (overlay) overlay.style.display = 'flex';
    if (content) content.style.display = 'none';
}

function hideLoadingOverlay() {
    const overlay = document.getElementById('form-loading');
    const content = document.getElementById('form-content');
    if (overlay) overlay.style.display = 'none';
    if (content) content.style.display = 'block';
}

// ---------------------------------------------------------------------------
// UI helpers — submit button loading state
// ---------------------------------------------------------------------------
function showSubmitLoading() {
    const btn        = document.getElementById('submit-btn');
    const btnText    = btn && btn.querySelector('.btn-text');
    const btnLoading = btn && btn.querySelector('.btn-loading');
    if (btnText)    btnText.style.display = 'none';
    if (btnLoading) btnLoading.style.display = 'flex';
    if (btn)        btn.disabled = true;
}

function hideSubmitLoading() {
    const btn        = document.getElementById('submit-btn');
    const btnText    = btn && btn.querySelector('.btn-text');
    const btnLoading = btn && btn.querySelector('.btn-loading');
    if (btnText)    btnText.style.display = 'inline-block';
    if (btnLoading) btnLoading.style.display = 'none';
    if (btn)        btn.disabled = false;
}

// ---------------------------------------------------------------------------
// Show different states (invalid link, already submitted, form, thank you)
// ---------------------------------------------------------------------------
function showInvalidLink() {
    hideLoadingOverlay();
    hideError();
    hideSuccess();
    document.getElementById('client-form').style.display = 'none';
    document.getElementById('thank-you').style.display = 'none';
    document.getElementById('already-submitted').style.display = 'none';
    document.getElementById('invalid-link').style.display = 'block';
}

function showAlreadySubmitted() {
    hideLoadingOverlay();
    hideError();
    hideSuccess();
    document.getElementById('client-form').style.display = 'none';
    document.getElementById('thank-you').style.display = 'none';
    document.getElementById('invalid-link').style.display = 'none';
    document.getElementById('already-submitted').style.display = 'block';
}

function showForm() {
    hideLoadingOverlay();
    hideError();
    hideSuccess();
    document.getElementById('invalid-link').style.display = 'none';
    document.getElementById('already-submitted').style.display = 'none';
    document.getElementById('thank-you').style.display = 'none';
    document.getElementById('client-form').style.display = 'block';
}

function showThankYou() {
    document.getElementById('client-form').style.display = 'none';
    document.getElementById('invalid-link').style.display = 'none';
    document.getElementById('already-submitted').style.display = 'none';
    document.getElementById('thank-you').style.display = 'block';
}

// ---------------------------------------------------------------------------
// Initialize the form page
//   1. Read the "id" query parameter (clientFormId)
//   2. Look up the client in Firestore
//   3. Show the appropriate state (form / invalid / already submitted)
//
// IMPORTANT: This query requires a Firestore composite index on the
//            "clientFormId" field of the "clients" collection.
//            Create it in Firebase Console > Firestore > Indexes.
// ---------------------------------------------------------------------------
async function initForm() {
    const params  = new URLSearchParams(window.location.search);
    const formId  = params.get('id');

    // --- No id in URL → invalid link ---
    if (!formId) {
        showInvalidLink();
        return;
    }

    showLoadingOverlay();

    try {
        const snapshot = await db
            .collection('clients')
            .where('clientFormId', '==', formId)
            .limit(1)
            .get();

        hideLoadingOverlay();

        // --- No matching client → invalid link ---
        if (snapshot.empty) {
            showInvalidLink();
            return;
        }

        const doc    = snapshot.docs[0];
        const data   = doc.data();
        currentClientId = doc.id;

        // --- Already submitted (or beyond) → show message ---
        if (data.status !== 'pending_form') {
            showAlreadySubmitted();
            return;
        }

        // --- Ready to fill the form ---
        showForm();

    } catch (error) {
        hideLoadingOverlay();
        showError(getFriendlyError(error));
        console.error('[FitForce AI] Form initialization error:', error);
    }
}

// ---------------------------------------------------------------------------
// Validate all form fields before submission
// Returns true if valid, false otherwise (shows first error).
// ---------------------------------------------------------------------------
function validateForm() {
    hideError();

    // Collect all required text/select/number fields
    const requiredFields = [
        'name',
        'phone',
        'age',
        'weight',
        'height',
        'fitnessGoal',
        'fitnessLevel',
        'likedFoods',
        'dislikedFoods',
        'trainingDaysPerWeek',
        'mealsPerDay',
    ];

    for (const fieldId of requiredFields) {
        const el = document.getElementById(fieldId);
        if (!el || !el.value.trim()) {
            const label = el && el.previousElementSibling
                ? el.previousElementSibling.textContent.replace('*', '').trim()
                : fieldId;
            showError('Please fill in: ' + label + '.');
            return false;
        }
    }

    // Validate Age
    const age = parseInt(document.getElementById('age').value);
    if (isNaN(age) || age < 1 || age > 120) {
        showError('Please enter a valid age (1–120).');
        return false;
    }

    // Validate Weight
    const weight = parseFloat(document.getElementById('weight').value);
    if (isNaN(weight) || weight < 30 || weight > 300) {
        showError('Please enter a valid weight in kg (30–300).');
        return false;
    }

    // Validate Height
    const height = parseInt(document.getElementById('height').value);
    if (isNaN(height) || height < 100 || height > 250) {
        showError('Please enter a valid height in cm (100–250).');
        return false;
    }

    // Validate Training Days
    const trainingDays = parseInt(document.getElementById('trainingDaysPerWeek').value);
    if (isNaN(trainingDays) || trainingDays < 1 || trainingDays > 7) {
        showError('Training days per week must be between 1 and 7.');
        return false;
    }

    // Validate Meals Per Day
    const mealsPerDay = parseInt(document.getElementById('mealsPerDay').value);
    if (isNaN(mealsPerDay) || mealsPerDay < 1 || mealsPerDay > 10) {
        showError('Meals per day must be between 1 and 10.');
        return false;
    }

    return true;
}

// ---------------------------------------------------------------------------
// Handle form submission
//   1. Validate all fields
//   2. Show loading state on the button
//   3. Build the update payload with all form data + status change
//   4. Update the Firestore document
//   5. Show thank-you confirmation
// ---------------------------------------------------------------------------
async function handleSubmit(e) {
    e.preventDefault();

    hideError();
    hideSuccess();

    // --- Validation ---
    if (!validateForm()) {
        return;
    }

    showSubmitLoading();

    try {
        // Build the update object with all form fields
        const updateData = {
            // Basic info
            name:                   document.getElementById('name').value.trim(),
            phone:                  document.getElementById('phone').value.trim(),
            age:                    parseInt(document.getElementById('age').value),
            weight:                 parseFloat(document.getElementById('weight').value),
            height:                 parseInt(document.getElementById('height').value),

            // Fitness profile
            fitnessGoal:            document.getElementById('fitnessGoal').value,
            fitnessLevel:           document.getElementById('fitnessLevel').value,
            trainingDaysPerWeek:    parseInt(document.getElementById('trainingDaysPerWeek').value),
            mealsPerDay:            parseInt(document.getElementById('mealsPerDay').value),

            // Preferences & health
            likedFoods:             document.getElementById('likedFoods').value.trim(),
            dislikedFoods:          document.getElementById('dislikedFoods').value.trim(),
            injuries:               document.getElementById('injuries').value.trim(),

            // Status & timestamps
            status:                 'form_submitted',
            subscriptionStartDate:  firebase.firestore.FieldValue.serverTimestamp(),
            updatedAt:              firebase.firestore.FieldValue.serverTimestamp(),
        };

        // Update the existing client document (preserves coachId, clientFormId, createdAt)
        await db.collection('clients').doc(currentClientId).update(updateData);

        // Show thank-you confirmation
        showThankYou();

    } catch (error) {
        showError(getFriendlyError(error));
        console.error('[FitForce AI] Form submission error:', error);
    } finally {
        hideSubmitLoading();
    }
}

// ---------------------------------------------------------------------------
// Page initialization — wire up the form and start the form lookup
// ---------------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
    // Look up the client link and render the appropriate state
    initForm();

    // Wire up the form submission handler
    const form = document.getElementById('client-form');
    if (form) {
        form.addEventListener('submit', handleSubmit);
    }
});
