/**
 * pdf-export.js
 *
 * Generates a PDF export of a client's plan using jsPDF + autoTable.
 *
 * The PDF contains:
 *   - Header: "FitForce AI" + client name
 *   - Client summary: goal, weight, height, age, subscription dates
 *   - A clean table of the weekly plan (Day, Breakfast, Lunch, Dinner,
 *     Snacks, Training)
 *
 * The file is named "<ClientName>_Plan.pdf" (spaces and special chars
 * replaced with underscores).
 *
 * Dependencies:
 *   - jsPDF UMD build loaded via CDN (window.jspdf)
 *   - jsPDF autoTable plugin loaded via CDN
 *   - client-detail.js — provides global helper functions:
 *       formatDate(), getGoalLabel(), getLevelLabel(), escapeHtml()
 *     (these are called at runtime, not at script-load time)
 *
 * Called from client-detail.js via:
 *     generateClientPDF(clientData, weeklyPlan);
 *
 * To use independently:
 *     generateClientPDF(
 *         { name: "Jane Doe", fitnessGoal: "muscle_gain", weight: 65, ... },
 *         [ { day: "Monday", meals: { breakfast: "...", ... }, training: "..." }, ... ]
 *     );
 */

// ---------------------------------------------------------------------------
// Generate and download a PDF for a client's weekly plan
//
// @param {Object}    clientData  — Firestore client document data
// @param {Array}     weeklyPlan  — Array of 7 day objects:
//                                  { day, meals: { breakfast, lunch, dinner, snacks }, training }
// ---------------------------------------------------------------------------
function generateClientPDF(clientData, weeklyPlan) {
    // --- Safety check: ensure jsPDF is loaded ---
    if (typeof window === 'undefined' || !window.jspdf || !window.jspdf.jsPDF) {
        console.error('[FitForce AI] jsPDF is not loaded. Cannot generate PDF.');
        if (typeof showToast === 'function') {
            showToast('PDF export failed. jsPDF is not loaded.', true);
        }
        return;
    }

    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF('p', 'mm', 'a4');

    var margin = 20;
    var pageWidth = 210; // A4 width in mm
    var yPos = margin;

    // ======================================================================
    // Header
    // ======================================================================
    doc.setFontSize(26);
    doc.setFont('helvetica', 'bold');
    doc.text('FitForce AI', margin, yPos);
    yPos += 10;

    doc.setFontSize(20);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(74, 74, 74);
    doc.text(clientData.name || 'Client', margin, yPos);
    yPos += 12;

    // Separator line
    doc.setDrawColor(39, 174, 96);
    doc.setLineWidth(1);
    doc.line(margin, yPos, pageWidth - margin, yPos);
    yPos += 10;

    // ======================================================================
    // Client summary
    // ======================================================================
    doc.setTextColor(51, 51, 51);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');

    var lineHeight = 5.5;
    var summary = [
        'Goal:             ' + (getGoalLabel && getGoalLabel(clientData.fitnessGoal) || clientData.fitnessGoal || '—'),
        'Fitness Level:    ' + (getLevelLabel && getLevelLabel(clientData.fitnessLevel) || clientData.fitnessLevel || '—'),
        'Weight:           ' + (clientData.weight ? clientData.weight + ' kg' : '—'),
        'Height:           ' + (clientData.height ? clientData.height + ' cm' : '—'),
        'Age:              ' + (clientData.age || '—'),
    ];

    summary.forEach(function (line) {
        doc.text(line, margin, yPos);
        yPos += lineHeight;
    });

    yPos += 2; // spacing before subscription

    // Subscription dates
    doc.setFont('helvetica', 'bold');
    doc.text('Subscription', margin, yPos);
    yPos += lineHeight;
    doc.setFont('helvetica', 'normal');
    doc.text('  Start: ' + (formatDate && formatDate(clientData.subscriptionStartDate) || '—'), margin, yPos);
    yPos += lineHeight;
    doc.text('  End:  ' + (formatDate && formatDate(clientData.subscriptionEndDate) || '—'), margin, yPos);
    yPos += 10;

    // ======================================================================
    // Weekly plan table
    // ======================================================================
    if (weeklyPlan && weeklyPlan.length > 0 && typeof doc.autoTable === 'function') {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(39, 174, 96);
        doc.text('Weekly Plan', margin, yPos);
        yPos += 4;

        var tableBody = weeklyPlan.map(function (dayPlan) {
            var meals = dayPlan.meals || {};
            return [
                dayPlan.day || '',
                meals.breakfast || '',
                meals.lunch || '',
                meals.dinner || '',
                meals.snacks || '',
                dayPlan.training || ''
            ];
        });

        doc.autoTable({
            startY: yPos,
            head: [['Day', 'Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Training']],
            body: tableBody,
            styles: {
                fontSize: 8,
                cellPadding: 3,
                overflow: 'linebreak',
            },
            headStyles: {
                fillColor: [39, 174, 96],
                textColor: 255,
                fontStyle: 'bold',
            },
            theme: 'grid',
            didDrawPage: function () {
                // Footer with page number
                doc.setFontSize(8);
                doc.setTextColor(150, 150, 150);
                var pageNumber = doc.internal.getNumberOfPages();
                doc.text('Page ' + pageNumber, pageWidth / 2, 285, { align: 'center' });
            },
        });
    } else if (weeklyPlan && weeklyPlan.length > 0) {
        // Fallback: manual table without autoTable
        doc.setFontSize(10);
        doc.setTextColor(39, 174, 96);
        doc.text('Weekly Plan (manual table)', margin, yPos);
        yPos += 8;

        // Column headers
        var headers = ['Day', 'Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Training'];
        var colWidths = [28, 30, 30, 30, 30, 35];
        var x = margin;

        doc.setFont('helvetica', 'bold');
        headers.forEach(function (h, i) {
            doc.text(h, x, yPos);
            x += colWidths[i];
        });
        yPos += lineHeight;

        // Data rows
        doc.setFont('helvetica', 'normal');
        weeklyPlan.forEach(function (dayPlan) {
            var meals = dayPlan.meals || {};
            var row = [
                dayPlan.day || '',
                meals.breakfast || '',
                meals.lunch || '',
                meals.dinner || '',
                meals.snacks || '',
                dayPlan.training || ''
            ];
            x = margin;
            row.forEach(function (cell, i) {
                doc.text(cell, x, yPos);
                x += colWidths[i];
            });
            yPos += lineHeight;
        });
    }

    // ======================================================================
    // Save the PDF
    // ======================================================================
    var safeName = (clientData.name || 'client')
        .replace(/[^a-zA-Z0-9]/g, '_')
        .replace(/_+/g, '_')
        .trim('_');

    doc.save(safeName + '_Plan.pdf');
}
