/**
 * dashboard.js
 *
 * Core dashboard logic for FitForce AI.
 *
 * Handles:
 *   - Auth guard: redirects to login.html if the user is not signed in
 *     OR if the coach's Firestore "status" is not "active".
 *   - Loading and displaying the logged-in coach's name in the header.
 *   - Loading and rendering the coach's clients in a table (filtered by coachId).
 *   - Creating a new client document in the "clients" Firestore collection
 *     with status "pending_form", a server timestamp, and a generated UUID
 *     (clientFormId). After creation, shows a modal with a shareable link.
 *   - Client row clicks → navigates to client-detail.html?id=<clientDocId>.
 *   - Logout, loading states, error messages, and toast notifications.
 *
 * Dependencies (loaded BEFORE this script on the page):
 *   1. Firebase compat SDK (app, auth, firestore) via CDN
 *   2. assets/js/firebase-config.js  — initializes Firebase, sets window.firebase, window.db, window.auth
 *   3. assets/js/auth.js             — provides the global logout() function
 *   4. assets/css/styles.css         — dashboard, table, modal, toast styles
 *
 * IMPORTANT: A Firestore composite index is needed for the clients query
 * (collection group query on coachId). In the Firebase Console, go to
 * Firestore > Indexes and create a composite index on "clients" with
 * field "coachId" (Ascending). Test mode usually auto-suggests this.
 */

// ---------------------------------------------------------------------------
// Firestore status value → human-readable label mapping
// ---------------------------------------------------------------------------
const STATUS_LABELS = {
    'pending_form':   'Waiting for client to fill form',
    'form_submitted': 'Form submitted',
    'plan_ready':     'Plan ready',
    'active':         'Active',
    'inactive':       'Inactive',
};

function getStatusLabel(status) {
    return STATUS_LABELS[status] || status || 'Unknown';
}

// ---------------------------------------------------------------------------
// Format a Firestore Timestamp, Date, or ISO string for display
// ---------------------------------------------------------------------------
function formatDate(value) {
    if (!value) return '—';

    let date;
    if (typeof value.toDate === 'function') {
        // Firestore Timestamp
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
// Generate a random UUID (v4) for the clientFormId field
// Uses the Web Crypto API when available, falls back to math.random.
// ---------------------------------------------------------------------------
function generateUUID() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    // Fallback for older browsers
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

// ---------------------------------------------------------------------------
// Global reference to the currently authenticated and authorized coach
// ---------------------------------------------------------------------------
let currentUser = null;

// ---------------------------------------------------------------------------
// Show / hide the full-page loading overlay (shown during auth check)
// ---------------------------------------------------------------------------
function showAuthLoading() {
    const overlay = document.getElementById('auth-loading');
    const content = document.getElementById('dashboard-content');
    if (overlay) overlay.style.display = 'flex';
    if (content) content.style.display = 'none';
}

function hideAuthLoading() {
    const overlay = document.getElementById('auth-loading');
    const content = document.getElementById('dashboard-content');
    if (overlay) overlay.style.display = 'none';
    if (content) content.style.display = 'block';
}

// ---------------------------------------------------------------------------
// Auth guard — verify the user is signed in and has "active" coach status.
//   If not authenticated → redirect to login.html.
//   If authenticated but not active → redirect to login.html.
//   If active → proceed to load the dashboard.
// ---------------------------------------------------------------------------
function initAuthGuard() {
    firebase.auth().onAuthStateChanged(async (user) => {
        if (!user) {
            window.location.href = 'login.html';
            return;
        }

        try {
            const doc = await db.collection('coaches').doc(user.uid).get();

            if (!doc.exists || doc.data().status !== 'active') {
                // Pending or unknown status — force re-login
                window.location.href = 'login.html';
                return;
            }

            currentUser = user;
            await loadDashboard(user);
            hideAuthLoading();
        } catch (error) {
            console.error('[FitForce AI] Auth guard error:', error);
            window.location.href = 'login.html';
        }
    });
}

// ---------------------------------------------------------------------------
// Load the coach's name and client list
// ---------------------------------------------------------------------------
async function loadDashboard(user) {
    // --- Load coach name for the header ---
    const coachNameEl = document.getElementById('coach-name');
    if (coachNameEl) {
        try {
            const doc = await db.collection('coaches').doc(user.uid).get();
            if (doc.exists) {
                const name = doc.data().name || 'Coach';
                coachNameEl.textContent = 'Welcome, ' + name;
            }
        } catch (e) {
            console.error('[FitForce AI] Failed to load coach name:', e);
        }
    }

    // --- Load and render clients ---
    await loadClients(user);
}

// ---------------------------------------------------------------------------
// Fetch all clients belonging to this coach from Firestore
// ---------------------------------------------------------------------------
async function loadClients(user) {
    const tbody        = document.getElementById('clients-tbody');
    const emptyState   = document.getElementById('empty-state');
    const clientCount  = document.getElementById('client-count');

    if (!tbody) return;

    try {
        const snapshot = await db
            .collection('clients')
            .where('coachId', '==', user.uid)
            .get();

        const clients = [];
        snapshot.forEach((doc) => {
            clients.push({ id: doc.id, ...doc.data() });
        });

        // Sort by createdAt descending (newest first)
        clients.sort((a, b) => {
            if (!a.createdAt) return 1;
            if (!b.createdAt) return -1;
            return b.createdAt.toMillis() - a.createdAt.toMillis();
        });

        // Update client count badge
        if (clientCount) {
            clientCount.textContent = clients.length + ' ' +
                (clients.length === 1 ? 'client' : 'clients');
        }

        // Toggle between table and empty state
        if (clients.length === 0) {
            tbody.innerHTML = '';
            if (emptyState) emptyState.style.display = 'block';
        } else {
            if (emptyState) emptyState.style.display = 'none';
            renderClientsTable(clients);
        }
    } catch (error) {
        console.error('[FitForce AI] Failed to load clients:', error);
        tbody.innerHTML =
            '<tr><td colspan="3" class="error-cell">' +
            'Failed to load clients. Please refresh the page.' +
            '</td></tr>';
        if (emptyState) emptyState.style.display = 'none';
    }
}

// ---------------------------------------------------------------------------
// Render client rows in the table <tbody>
// Each row is clickable and links to client-detail.html?id=<docId>
// ---------------------------------------------------------------------------
function renderClientsTable(clients) {
    const tbody = document.getElementById('clients-tbody');
    if (!tbody) return;

    tbody.innerHTML = clients.map((client) => {
        // Determine row CSS class based on status for styling
        const statusClass = client.status || 'unknown';

        // Client name — may be empty until the client fills the form
        const nameDisplay = client.name
            ? '<span class="client-name">' + escapeHtml(client.name) + '</span>'
            : '<span class="placeholder-text">Not filled yet</span>';

        return (
            '<tr class="client-row" data-id="' + escapeHtml(client.id) + '">' +
            '  <td>' + nameDisplay + '</td>' +
            '  <td>' +
            '    <span class="status-badge status-' + statusClass + '">' +
            '      ' + getStatusLabel(client.status) +
            '    </span>' +
            '  </td>' +
            '  <td class="client-sub-end">' + formatDate(client.subscriptionEndDate) + '</td>' +
            '</tr>'
        );
    }).join('');

    // Wire up click-to-open on each row
    tbody.querySelectorAll('.client-row').forEach((row) => {
        row.addEventListener('click', () => {
            const id = row.getAttribute('data-id');
            window.location.href = 'client-detail.html?id=' + id;
        });
    });
}

// ---------------------------------------------------------------------------
// Escape HTML to prevent XSS when rendering user-supplied data
// ---------------------------------------------------------------------------
function escapeHtml(text) {
    if (typeof text !== 'string') return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// ---------------------------------------------------------------------------
// Add Client — create a new client document in the "clients" Firestore
// collection with coachId, createdAt, status "pending_form", and a UUID
// clientFormId. After creation, show the shareable link modal.
// ---------------------------------------------------------------------------
async function addClient(user) {
    const btn = document.getElementById('add-client-btn');

    // --- Loading state ---
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span> Creating...';
    }

    try {
        const clientFormId = generateUUID();

        await db.collection('clients').add({
            coachId:      user.uid,
            createdAt:    firebase.firestore.FieldValue.serverTimestamp(),
            status:       'pending_form',
            clientFormId: clientFormId,
        });

        // Show the shareable link modal
        const link = window.location.origin + '/client-form.html?id=' + clientFormId;
        showLinkModal(link);

        // Refresh the client list to include the new entry
        await loadClients(user);

    } catch (error) {
        console.error('[FitForce AI] Failed to create client:', error);
        showToast('Failed to create client. Please try again.', true);
    } finally {
        // Restore button
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<span class="btn-text">+ Add Client</span>';
        }
    }
}

// ---------------------------------------------------------------------------
// Show / hide the shareable link modal
// ---------------------------------------------------------------------------
function showLinkModal(link) {
    const modal     = document.getElementById('link-modal');
    const linkInput = document.getElementById('client-link');

    if (modal && linkInput) {
        linkInput.value = link;
        modal.style.display = 'flex';
        // Auto-select the URL text so the coach can copy quickly
        linkInput.select();
    }
}

function hideLinkModal() {
    const modal = document.getElementById('link-modal');
    if (modal) modal.style.display = 'none';
}

// ---------------------------------------------------------------------------
// Copy the shareable link to the clipboard
// ---------------------------------------------------------------------------
function copyLink() {
    const linkInput = document.getElementById('client-link');
    if (!linkInput) return;

    // Try the legacy execCommand approach first (widely supported)
    linkInput.select();
    linkInput.setSelectionRange(0, 99999); // Support mobile

    const copied = document.execCommand('copy');

    if (copied) {
        showToast('Link copied to clipboard!');
    } else {
        // Fallback to the modern async Clipboard API
        navigator.clipboard.writeText(linkInput.value).then(() => {
            showToast('Link copied to clipboard!');
        }).catch(() => {
            showToast('Failed to copy link. Please copy manually.', true);
        });
    }
}

// ---------------------------------------------------------------------------
// Toast notification — brief message at the bottom of the screen
// ---------------------------------------------------------------------------
function showToast(message, isError) {
    let toast = document.getElementById('toast');
    if (!toast) {
        // Create if it doesn't exist in the DOM
        toast = document.createElement('div');
        toast.id = 'toast';
        toast.className = 'toast';
        document.body.appendChild(toast);
    }

    toast.textContent = message;
    toast.className = 'toast show' + (isError ? ' error' : '');

    setTimeout(() => {
        toast.className = 'toast';
    }, 3000);
}

// ---------------------------------------------------------------------------
// Page initialization — wire up all event listeners once DOM is ready
// ---------------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
    // 1. Run the auth guard (redirects to login if not active)
    initAuthGuard();

    // 2. Add Client button
    const addBtn = document.getElementById('add-client-btn');
    if (addBtn) {
        addBtn.addEventListener('click', () => {
            if (currentUser) {
                addClient(currentUser);
            }
        });
    }

    // 3. Modal: close button
    const closeModal = document.getElementById('close-modal');
    if (closeModal) {
        closeModal.addEventListener('click', hideLinkModal);
    }

    // 4. Modal: copy link button
    const copyBtn = document.getElementById('copy-btn');
    if (copyBtn) {
        copyBtn.addEventListener('click', copyLink);
    }

    // 5. Modal: close when clicking the backdrop (outside modal-content)
    const modal = document.getElementById('link-modal');
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) hideLinkModal();
        });
    }

    // 6. Close modal with Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') hideLinkModal();
    });
});
