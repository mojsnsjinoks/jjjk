/**
 * admin.js
 *
 * Admin dashboard logic for FitForce AI.
 *
 * Responsibilities:
 *   - Auth guard: checks that the signed-in user's email matches a hardcoded
 *     ADMIN_EMAIL. Non-admins are signed out and redirected to login.html.
 *   - Admin login form: email + password sign-in via Firebase Auth.
 *   - Coach list: loads ALL coaches from the Firestore "coaches" collection,
 *     sorts them (pending first), and renders a table with status badges.
 *   - Activate (pending→active), Deactivate (active→suspended),
 *     Reactivate (suspended→active) buttons per coach row.
 *   - Summary count: "X pending, Y active" coaches.
 *   - Logout via the shared logout() from auth.js.
 *
 * Security note: The ADMIN_EMAIL check is client-side (basic protection).
 * For production, enforce admin access via Firestore Security Rules.
 *
 * Dependencies (loaded BEFORE this script):
 *   1. Firebase compat SDK via CDN
 *   2. firebase-config.js — sets window.firebase, window.db, window.auth
 *   3. auth.js — provides global showError(), hideError(), showSuccess(),
 *      hideSuccess(), logout(), and loading-state helpers
 *   4. styles.css — dashboard, table, and notification styles
 */

// ---------------------------------------------------------------------------
// ADMIN EMAIL — REPLACE with your actual admin email address.
// Only the Firebase Auth user with this email can access admin.html.
// ---------------------------------------------------------------------------
const ADMIN_EMAIL = "admin@fitforce.ai"; // ← Replace this with your admin email

// ---------------------------------------------------------------------------
// Firestore status value → display label (coach-level statuses)
// ---------------------------------------------------------------------------
const COACH_STATUS_LABELS = {
    'pending':    'Pending',
    'active':     'Active',
    'suspended':  'Suspended',
};

function getCoachStatusLabel(status) {
    return COACH_STATUS_LABELS[status] || status || 'Unknown';
}

// ---------------------------------------------------------------------------
// Sort order for statuses (pending first, then active, then suspended)
// ---------------------------------------------------------------------------
const STATUS_ORDER = {
    'pending':    0,
    'active':     1,
    'suspended':  2,
};

// ---------------------------------------------------------------------------
// Global state
// ---------------------------------------------------------------------------
let currentAdmin = null;

// ---------------------------------------------------------------------------
// Helper: format a Firestore Timestamp or Date for display
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// Helper: escape HTML to prevent XSS when rendering Firestore data
// ---------------------------------------------------------------------------
function escapeHtml(str) {
    if (typeof str !== 'string') return '';
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Auth guard — the core of admin protection
//
// onAuthStateChanged fires on page load and on any auth state change.
//   - No user signed in → show the admin login form
//   - User signed in but email ≠ ADMIN_EMAIL → sign them out, redirect to login
//   - User is the admin → load the coach dashboard
// ---------------------------------------------------------------------------
function initAdminAuthGuard() {
    firebase.auth().onAuthStateChanged(function (user) {
        const loginSection = document.getElementById('admin-login-section');
        const dashboard    = document.getElementById('admin-dashboard');
        const loading      = document.getElementById('admin-loading');

        if (!user) {
            // Not signed in — show admin login form
            if (loading)  loading.style.display = 'none';
            if (loginSection) loginSection.style.display = 'block';
            if (dashboard)    dashboard.style.display = 'none';
            return;
        }

        // A user IS signed in — check if they're the admin
        if (user.email !== ADMIN_EMAIL) {
            // Not the admin — sign them out and redirect to coach login
            firebase.auth().signOut().then(function () {
                window.location.href = 'login.html';
            });
            return;
        }

        // Admin is confirmed — load the dashboard
        currentAdmin = user;
        hideError();
        hideSuccess();
        if (loading)  loading.style.display = 'none';
        if (loginSection) loginSection.style.display = 'none';
        if (dashboard)    dashboard.style.display = 'block';

        loadCoaches();
    });
}

// ---------------------------------------------------------------------------
// Admin login form handler
//
// Validates that the entered email matches ADMIN_EMAIL before attempting to
// sign in with Firebase Auth. This early check prevents non-admins from
// discovering whether their password is correct for the admin account.
// ---------------------------------------------------------------------------
async function handleAdminLogin(e) {
    e.preventDefault();
    hideError();
    hideSuccess();

    const email    = document.getElementById('admin-email').value.trim();
    const password = document.getElementById('admin-password').value;

    // --- Early validation: only the admin email is allowed ---
    if (email !== ADMIN_EMAIL) {
        showError('This login is only accessible to the authorized site administrator.');
        return;
    }

    if (!password) {
        showError('Please enter your password.');
        return;
    }

    // --- Loading state on the admin login button ---
    const btn = document.getElementById('admin-login-btn');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span> Signing In...';
    }

    try {
        await firebase.auth().signInWithEmailAndPassword(email, password);
        // onAuthStateChanged will fire and load the dashboard
    } catch (error) {
        showError(getFriendlyError(error));
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<span class="btn-text">Log In</span>';
        }
    }
}

// ---------------------------------------------------------------------------
// Load all coaches from Firestore and render the table
//
// Coaches are sorted: pending first, then active, then suspended.
// ---------------------------------------------------------------------------
async function loadCoaches() {
    const tbody = document.getElementById('coaches-tbody');
    const empty  = document.getElementById('coaches-empty');
    const summary = document.getElementById('admin-summary');

    if (!tbody) return;

    // Show loading state in the table
    tbody.innerHTML = '<tr><td colspan="6" class="loading-cell">Loading coaches...</td></tr>';
    if (empty) empty.style.display = 'none';
    if (summary) summary.innerHTML = '<span class="summary-loading">Loading coach data...</span>';

    hideError();
    hideSuccess();

    try {
        const snapshot = await db.collection('coaches').get();

        const coaches = [];
        snapshot.forEach(function (doc) {
            coaches.push({ id: doc.id, ...doc.data() });
        });

        // Sort: pending → active → suspended (unknown at the end)
        coaches.sort(function (a, b) {
            const aOrder = STATUS_ORDER[a.status] !== undefined ? STATUS_ORDER[a.status] : 99;
            const bOrder = STATUS_ORDER[b.status] !== undefined ? STATUS_ORDER[b.status] : 99;
            return aOrder - bOrder;
        });

        // Update summary count
        updateSummary(coaches);

        // Render table
        if (coaches.length === 0) {
            tbody.innerHTML = '';
            if (empty) empty.style.display = 'block';
        } else {
            renderCoachTable(coaches);
        }

    } catch (error) {
        console.error('[FitForce AI] Admin coach load error:', error);
        tbody.innerHTML = '<tr><td colspan="6" class="error-cell">Failed to load coaches. Please refresh.</td></tr>';
    }
}

// ---------------------------------------------------------------------------
// Update the summary count: "X pending, Y active coaches"
// ---------------------------------------------------------------------------
function updateSummary(coaches) {
    const pending   = coaches.filter(function (c) { return c.status === 'pending'; }).length;
    const active    = coaches.filter(function (c) { return c.status === 'active'; }).length;
    const suspended = coaches.filter(function (c) { return c.status === 'suspended'; }).length;
    const total     = coaches.length;

    const summary = document.getElementById('admin-summary');
    if (summary) {
        summary.innerHTML =
            '<div class="summary-row">' +
            '  <span class="summary-count summary-pending">' + pending + ' pending</span>' +
            '  <span class="summary-count summary-active">' + active + ' active</span>' +
            '  <span class="summary-count summary-suspended">' + suspended + ' suspended</span>' +
            '  <span class="summary-count summary-total">' + total + ' total</span>' +
            '</div>';
    }
}

// ---------------------------------------------------------------------------
// Render the coach table rows
// Each row has an action button based on the coach's current status.
// ---------------------------------------------------------------------------
function renderCoachTable(coaches) {
    const tbody = document.getElementById('coaches-tbody');
    if (!tbody) return;

    tbody.innerHTML = coaches.map(function (coach) {
        const statusLabel  = getCoachStatusLabel(coach.status);
        const statusClass  = 'status-' + (coach.status || 'unknown');
        const createdAt    = formatDate(coach.createdAt);
        const actionHtml   = renderActionButtons(coach.status, coach.id);

        return (
            '<tr class="coach-row" data-id="' + escapeHtml(coach.id) + '">' +
            '  <td class="coach-name">' + escapeHtml(coach.name || '—') + '</td>' +
            '  <td>' + escapeHtml(coach.email || '—') + '</td>' +
            '  <td>' + escapeHtml(coach.phone || '—') + '</td>' +
            '  <td><span class="status-badge ' + statusClass + '">' + statusLabel + '</span></td>' +
            '  <td class="coach-created">' + createdAt + '</td>' +
            '  <td class="action-cell">' + actionHtml + '</td>' +
            '</tr>'
        );
    }).join('');

    // Wire up action button click handlers via event delegation
    tbody.querySelectorAll('.coach-action-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
            const row     = btn.closest('tr');
            const coachId = row.getAttribute('data-id');
            const action  = btn.getAttribute('data-action');
            handleCoachAction(coachId, action, btn);
        });
    });
}

// ---------------------------------------------------------------------------
// Render the appropriate action button(s) for a coach based on their status
// ---------------------------------------------------------------------------
function renderActionButtons(status, coachId) {
    if (status === 'pending') {
        return '<button type="button" class="btn btn-primary btn-sm coach-action-btn" data-action="activate">Activate</button>';
    }
    if (status === 'active') {
        return '<button type="button" class="btn btn-secondary btn-sm coach-action-btn" data-action="suspend">Deactivate</button>';
    }
    if (status === 'suspended') {
        return (
            '<button type="button" class="btn btn-primary btn-sm coach-action-btn" data-action="reactivate">Reactivate</button>' +
            ' <button type="button" class="btn btn-secondary btn-sm coach-action-btn" data-action="suspend" style="margin-left: 6px;">Suspend</button>'
        );
    }
    return '<em>No actions</em>';
}

// ---------------------------------------------------------------------------
// Handle Activate / Deactivate / Reactivate for a coach
//
// action values: "activate" → status="active"
//                "suspend"   → status="suspended"
//                "reactivate" → status="active"
// ---------------------------------------------------------------------------
async function handleCoachAction(coachId, action, btn) {
    let newStatus;
    let btnLabel;

    switch (action) {
        case 'activate':
            newStatus = 'active';
            btnLabel  = 'Activated';
            break;
        case 'suspend':
            newStatus = 'suspended';
            btnLabel  = 'Deactivated';
            break;
        case 'reactivate':
            newStatus = 'active';
            btnLabel  = 'Reactivated';
            break;
        default:
            return;
    }

    // --- Button loading state ---
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving...';

    try {
        await db.collection('coaches').doc(coachId).update({
            status:     newStatus,
            updatedAt:  firebase.firestore.FieldValue.serverTimestamp(),
        });

        // Show temporary success state on the button
        btn.textContent = btnLabel + ' ✓';
        btn.classList.add('btn-success');

        // Reload the coach list after a short delay to show the UI update
        setTimeout(function () {
            loadCoaches();
        }, 1200);

    } catch (error) {
        console.error('[FitForce AI] Coach action error:', error);
        showError('Failed to update coach status. Please try again.');
        btn.textContent = originalText;
        btn.disabled = false;
    }
}

// ---------------------------------------------------------------------------
// Page initialization — wire up the admin login form and start the auth guard
// ---------------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', function () {
    // Start the auth guard (shows login form or dashboard based on auth state)
    initAdminAuthGuard();

    // Wire up the admin login form
    const loginForm = document.getElementById('admin-login-form');
    if (loginForm) {
        loginForm.addEventListener('submit', handleAdminLogin);
    }
});
