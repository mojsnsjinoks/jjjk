/**
 * client-detail.js
 *
 * Coach-facing client detail page logic for FitForce AI.
 *
 * Responsibilities:
 *   - Auth guard: requires a signed-in Firebase session with "active"
 *     coach status (redirects to login.html otherwise).
 *   - Reads the client document ID from the URL (?id=<docId>).
 *   - Loads the full client document from Firestore and renders:
 *     a) Client info (name, phone, age, weight, height, goal, fitness level,
 *        liked/disliked foods, injuries, training days, meals per day).
 *     b) Subscription start/end dates (end date is editable).
 *     c) An editable weekly plan table (8 rows: Monday–Sunday, columns for
 *        breakfast, lunch, dinner, snacks, and training).
 *   - Save Plan button: updates the Firestore document's "weeklyPlan" field
 *     as an array of 7 day objects: { day, meals: { breakfast, lunch, dinner, snacks }, training }
 *   - Update End Date button: sets the client's subscriptionEndDate field.
 *
 * Dependencies (loaded BEFORE this script):
 *   1. Firebase compat SDK via CDN
 *   2. firebase-config.js — sets window.firebase, window.db
 *   3. auth.js — provides global showError(), hideError(), showSuccess(),
 *      hideSuccess(), and logout() functions
 *   4. styles.css — form, table, info-item, and notification styles
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// Days of the week in display order (Monday → Sunday)
const DAYS_OF_WEEK = [
    'Monday', 'Tuesday', 'Wednesday', 'Thursday',
    'Friday', 'Saturday', 'Sunday'
];

// Lowercase slug IDs matching each day (for element IDs)
const DAY_IDS = [
    'monday', 'tuesday', 'wednesday', 'thursday',
    'friday', 'saturday', 'sunday'
];

// Fitness goal value → human-readable label
const GOAL_LABELS = {
    'fat_loss':        'Fat Loss',
    'muscle_gain':     'Muscle Gain',
    'general_fitness': 'General Fitness',
    'maintenance':     'Maintenance',
};

// Fitness level value → human-readable label
const LEVEL_LABELS = {
    'beginner':     'Beginner',
    'intermediate': 'Intermediate',
    'advanced':     'Advanced',
};

// ---------------------------------------------------------------------------
// Global state
// ---------------------------------------------------------------------------
let currentClientId = null;
let currentClientData = null;

// ---------------------------------------------------------------------------
// Helper functions
// ---------------------------------------------------------------------------

// Escape HTML to prevent XSS when rendering user data
function escapeHtml(str) {
    if (typeof str !== 'string') return '';
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Format a Firestore Timestamp / Date / ISO string for display
function formatDate(value) {
    if (!value) return '—';

    let date;
    if (typeof value.toDate === 'function') {
        date = value.toDate();
    } else if (value instanceof Date) {
        date = value;
    } else if (typeof value === 'string' || typeof value === 'number') {
        date = new Date(value);
    } else {
        return '—';
    }

    if (isNaN(date.getTime())) return '—';

    return date.toLocaleDateString('en-US', {
        year:  'numeric',
        month: 'short',
        day:   'numeric'
    });
}

// Format a Firestore Timestamp for HTML <input type="date"> (YYYY-MM-DD)
function formatDateForInput(timestamp) {
    if (!timestamp) return '';
    let date;
    if (typeof timestamp.toDate === 'function') {
        date = timestamp.toDate();
    } else {
        date = new Date(timestamp);
    }
    if (isNaN(date.getTime())) return '';

    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
}

// Convert a stored fitnessGoal value to a display label
function getGoalLabel(value) {
    return GOAL_LABELS[value] || value || '—';
}

// Convert a stored fitnessLevel value to a display label
function getLevelLabel(value) {
    return LEVEL_LABELS[value] || value || '—';
}

// Find a day's plan object from the weeklyPlan array by day name
function findDayPlan(weeklyPlan, dayName) {
    if (!weeklyPlan) return null;
    const found = weeklyPlan.find(function (d) {
        return d.day && d.day.toLowerCase() === dayName.toLowerCase();
    });
    return found || null;
}

// ---------------------------------------------------------------------------
// Auth guard — redirect to login.html if not authenticated or not active
// ---------------------------------------------------------------------------
function initAuthGuard() {
    firebase.auth().onAuthStateChanged(function (user) {
        if (!user) {
            window.location.href = 'login.html';
            return;
        }

        db.collection('coaches').doc(user.uid).get().then(function (doc) {
            if (!doc.exists || doc.data().status !== 'active') {
                window.location.href = 'login.html';
                return;
            }

            // Active coach — proceed to load the client page
            initDetailPage(user);
        }).catch(function () {
            window.location.href = 'login.html';
        });
    });
}

// ---------------------------------------------------------------------------
// Initialize the detail page after auth is confirmed:
//   1. Read client ID from URL
//   2. Load client document from Firestore
//   3. Render client info, subscription dates, and weekly plan table
// ---------------------------------------------------------------------------
function initDetailPage(user) {
    const params    = new URLSearchParams(window.location.search);
    const clientId  = params.get('id');

    if (!clientId) {
        hideDetailLoading();
        showError('No client ID specified. <a href="dashboard.html">Go back to dashboard</a>.');
        return;
    }

    currentClientId = clientId;

    db.collection('clients').doc(clientId).get().then(function (doc) {
        if (!doc.exists) {
            hideDetailLoading();
            showError('Client not found.');
            return;
        }

        const data = doc.data();

        // Verify the client belongs to this coach
        if (data.coachId !== user.uid) {
            hideDetailLoading();
            showError('You do not have permission to view this client.');
            return;
        }

        currentClientData = data;

        // Render everything
        renderClientInfo(data);
        renderPlanTable(data.weeklyPlan || []);

        hideDetailLoading();
    }).catch(function (error) {
        hideDetailLoading();
        showError('Failed to load client data. Please try again.');
        console.error('[FitForce AI] Client detail load error:', error);
    });
}

// ---------------------------------------------------------------------------
// Show / hide the loading overlay
// ---------------------------------------------------------------------------
function showDetailLoading() {
    var el = document.getElementById('detail-loading');
    if (el) el.style.display = 'flex';
    var content = document.getElementById('detail-content');
    if (content) content.style.display = 'none';
}

function hideDetailLoading() {
    var el = document.getElementById('detail-loading');
    if (el) el.style.display = 'none';
    var content = document.getElementById('detail-content');
    if (content) content.style.display = 'block';
}

// ---------------------------------------------------------------------------
// Render the client info grid (name, goal, weight, foods, etc.)
// ---------------------------------------------------------------------------
function renderClientInfo(data) {
    function setText(id, value) {
        var el = document.getElementById(id);
        if (el) el.textContent = value || '—';
    }

    setText('info-name',             data.name);
    setText('info-phone',            data.phone);
    setText('info-age',              data.age !== undefined && data.age !== null ? data.age : '—');
    setText('info-weight',           data.weight ? data.weight + ' kg' : '—');
    setText('info-height',           data.height ? data.height + ' cm' : '—');
    setText('info-goal',             getGoalLabel(data.fitnessGoal));
    setText('info-level',            getLevelLabel(data.fitnessLevel));
    setText('info-training-days',    data.trainingDaysPerWeek || '—');
    setText('info-meals',            data.mealsPerDay || '—');
    setText('info-liked',            data.likedFoods);
    setText('info-disliked',         data.dislikedFoods);
    setText('info-injuries',         data.injuries || 'Not specified');

    // Subscription start date
    setText('sub-start', formatDate(data.subscriptionStartDate));

    // Pre-fill the subscription end date input if one is already set
    var endInput = document.getElementById('subscriptionEndDate');
    if (endInput) {
        endInput.value = formatDateForInput(data.subscriptionEndDate);
    }
}

// ---------------------------------------------------------------------------
// Render the weekly plan table with editable inputs
// ---------------------------------------------------------------------------
function renderPlanTable(weeklyPlan) {
    var tbody = document.getElementById('plan-tbody');
    if (!tbody) return;

    var rows = DAYS_OF_WEEK.map(function (day, i) {
        var dayId   = DAY_IDS[i];
        var dayPlan = findDayPlan(weeklyPlan, day) || { meals: {}, training: '' };
        var meals   = dayPlan.meals || {};

        var breakfast = escapeHtml(meals.breakfast || '');
        var lunch     = escapeHtml(meals.lunch || '');
        var dinner    = escapeHtml(meals.dinner || '');
        var snacks    = escapeHtml(meals.snacks || '');
        var training  = escapeHtml(dayPlan.training || '');

        return (
            '<tr>' +
            '  <td class="day-cell">' + day + '</td>' +
            '  <td><input type="text" id="' + dayId + '-breakfast" class="plan-input" placeholder="Breakfast" value="' + breakfast + '"></td>' +
            '  <td><input type="text" id="' + dayId + '-lunch" class="plan-input" placeholder="Lunch" value="' + lunch + '"></td>' +
            '  <td><input type="text" id="' + dayId + '-dinner" class="plan-input" placeholder="Dinner" value="' + dinner + '"></td>' +
            '  <td><input type="text" id="' + dayId + '-snacks" class="plan-input" placeholder="Snacks" value="' + snacks + '"></td>' +
            '  <td><input type="text" id="' + dayId + '-training" class="plan-input plan-input-wide" placeholder="Training plan" value="' + training + '"></td>' +
            '</tr>'
        );
    });

    tbody.innerHTML = rows.join('');
}

// ---------------------------------------------------------------------------
// Collect the weekly plan data from the form inputs
// Returns an array of 7 day objects: { day, meals: {breakfast, lunch, dinner, snacks}, training }
// ---------------------------------------------------------------------------
function getWeeklyPlanFromForm() {
    return DAYS_OF_WEEK.map(function (day, i) {
        var dayId = DAY_IDS[i];
        return {
            day: day,
            meals: {
                breakfast: document.getElementById(dayId + '-breakfast').value.trim(),
                lunch:     document.getElementById(dayId + '-lunch').value.trim(),
                dinner:    document.getElementById(dayId + '-dinner').value.trim(),
                snacks:    document.getElementById(dayId + '-snacks').value.trim(),
            },
            training: document.getElementById(dayId + '-training').value.trim()
        };
    });
}

// ---------------------------------------------------------------------------
// Save Plan — update the Firestore "clients" document's weeklyPlan field
// ---------------------------------------------------------------------------
async function savePlan() {
    var btn = document.getElementById('save-plan-btn');

    // Loading state
    if (btn) {
        btn.disabled = true;
        var btnText = btn.querySelector('.btn-text');
        var btnLoading = btn.querySelector('.btn-loading');
        if (btnText) btnText.style.display = 'none';
        if (btnLoading) btnLoading.style.display = 'flex';
    }

    hideError();
    hideSuccess();

    try {
        var weeklyPlan = getWeeklyPlanFromForm();

        await db.collection('clients').doc(currentClientId).update({
            weeklyPlan: weeklyPlan,
            updatedAt:  firebase.firestore.FieldValue.serverTimestamp(),
        });

        showSuccess('Plan saved successfully!');
    } catch (error) {
        console.error('[FitForce AI] Failed to save plan:', error);
        showError('Failed to save the plan. Please try again.');
    } finally {
        // Restore button
        if (btn) {
            btn.disabled = false;
            var btnText = btn.querySelector('.btn-text');
            var btnLoading = btn.querySelector('.btn-loading');
            if (btnText) btnText.style.display = 'inline-block';
            if (btnLoading) btnLoading.style.display = 'none';
        }
    }
}

// ---------------------------------------------------------------------------
// Update Subscription End Date
// ---------------------------------------------------------------------------
async function updateSubscriptionEnd() {
    var dateInput = document.getElementById('subscriptionEndDate');
    if (!dateInput || !dateInput.value) {
        showError('Please select a date first.');
        return;
    }

    hideError();
    hideSuccess();

    try {
        var date = new Date(dateInput.value);

        await db.collection('clients').doc(currentClientId).update({
            subscriptionEndDate: firebase.firestore.Timestamp.fromDate(date),
            updatedAt:           firebase.firestore.FieldValue.serverTimestamp(),
        });

        // Update the displayed start date and client data
        if (currentClientData) {
            currentClientData.subscriptionEndDate = firebase.firestore.Timestamp.fromDate(date);
        }

        showSuccess('Subscription end date updated.');
    } catch (error) {
        console.error('[FitForce AI] Failed to update subscription end:', error);
        showError('Failed to update the subscription end date. Please try again.');
    }
}

// ---------------------------------------------------------------------------
// Download PDF — delegates to pdf-export.js
// ---------------------------------------------------------------------------
function downloadPDF() {
    if (!currentClientData) return;

    var weeklyPlan = getWeeklyPlanFromForm();
    generateClientPDF(currentClientData, weeklyPlan);
}

// ---------------------------------------------------------------------------
// Page initialization
// ---------------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', function () {
    // Start the auth guard
    initAuthGuard();

    // Wire up Save Plan button
    var saveBtn = document.getElementById('save-plan-btn');
    if (saveBtn) {
        saveBtn.addEventListener('click', savePlan);
    }

    // Wire up Update End Date button
    var updateSubBtn = document.getElementById('update-sub-btn');
    if (updateSubBtn) {
        updateSubBtn.addEventListener('click', updateSubscriptionEnd);
    }

    // Wire up Download PDF button
    var pdfBtn = document.getElementById('download-pdf-btn');
    if (pdfBtn) {
        pdfBtn.addEventListener('click', downloadPDF);
    }
});
