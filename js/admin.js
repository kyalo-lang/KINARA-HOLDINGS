/* ==========================================================================
   KNR Group — Owner Admin Dashboard Logic
   ========================================================================== */

(async function () {
  "use strict";

  const CFG = window.KNR_CONFIG;
  const SVC = window.KNR_SERVICE;
  const UI = window.KNR_UI;

  const ctx = await UI.requireAuth({ requiredRole: "admin", activePage: "admin" });
  if (!ctx) {
    const gate = document.getElementById("owner-login-gate");
    if (gate) {
      gate.classList.remove("hidden");
      const errBox = document.getElementById("owner-login-err");
      const loginForm = document.getElementById("owner-login-form");
      const btn = document.getElementById("owner-login-btn");
      loginForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        errBox.classList.add("hidden");
        btn.disabled = true;
        btn.textContent = "Unlocking...";
        try {
          const user = await SVC.login(
            document.getElementById("owner-email").value,
            document.getElementById("owner-password").value
          );
          if (user.role !== "admin") {
            await SVC.logout();
            throw new Error("This route is restricted to the Owner Admin account.");
          }
          window.location.reload();
        } catch (err) {
          errBox.textContent = err.message || "Invalid Owner credentials.";
          errBox.classList.remove("hidden");
        } finally {
          btn.disabled = false;
          btn.textContent = "Unlock Owner Dashboard";
        }
      });
    }
    return;
  }

  const dashShell = document.getElementById("owner-dashboard-shell");
  if (dashShell) dashShell.classList.remove("hidden");

  const adminUser = ctx.user;
  let activeBranchId = CFG.activeBranchId;
  let activeBranch = null;
  let branchesList = [];
  let inventory = [];
  let costsMap = {};
  let allReports = [];
  let restockOrders = [];
  let activeStockSection = "moto_hardware";

  // Init filter defaults
  const today = SVC.getTodayDateKey();
  document.getElementById("filter-day").value = today;
  document.getElementById("filter-month").value = today.slice(0, 7);
  document.getElementById("filter-year").value = today.slice(0, 4);

  function getIsoWeekString(dateStr) {
    const parts = dateStr.split("-").map(Number);
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return d.getUTCFullYear() + "-W" + String(weekNo).padStart(2, "0");
  }

  function getWeekRangeFromIso(weekStr) {
    const m = /^(\d{4})-W(\d{2})$/.exec(weekStr || "");
    if (!m) return null;
    const year = Number(m[1]);
    const week = Number(m[2]);
    const simple = new Date(Date.UTC(year, 0, 1 + (week - 1) * 7));
    const dow = simple.getUTCDay() || 7;
    const monday = new Date(simple);
    monday.setUTCDate(simple.getUTCDate() - dow + 1);
    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);
    return {
      start: monday.toISOString().slice(0, 10),
      end: sunday.toISOString().slice(0, 10)
    };
  }

  const weekInp = document.getElementById("filter-week");
  if (weekInp) weekInp.value = getIsoWeekString(today);

  async function loadBranchData() {
    branchesList = await SVC.getAllRegisteredBranches();
    const switcher = document.getElementById("branch-switcher");
    switcher.innerHTML = branchesList.map(function (b) {
      return `<option value="${SVC.escapeHtml(b.branchId)}" ${b.branchId === activeBranchId ? "selected" : ""}>${SVC.escapeHtml(b.branchName)}</option>`;
    }).join("");

    activeBranch = await SVC.getBranch(activeBranchId);
    inventory = await SVC.getInventory(activeBranchId);
    costsMap = await SVC.getAdminInventoryCosts(activeBranchId);
    allReports = await SVC.listDailyReports(activeBranchId);
    restockOrders = await SVC.listRestockOrders(activeBranchId);

    const mgrLine = (activeBranch.managerName || "Manager") +
      (activeBranch.managerPhone ? " (" + activeBranch.managerPhone + ")" : "");
    document.getElementById("admin-branch-manager").textContent = mgrLine;
    document.getElementById("print-branch-meta").textContent =
      "Branch: " + (activeBranch.branchName || activeBranchId) + " • Manager: " + mgrLine;

    // Kill-switch UI
    const ksToggle = document.getElementById("kill-switch-toggle");
    ksToggle.checked = Boolean(activeBranch.killSwitch);
    updateKillSwitchLabel(Boolean(activeBranch.killSwitch));

    // Rates
    const rates = activeBranch.defaultRates || { barbershopRateKes: 100, phoneChargingRateKes: 20 };
    document.getElementById("rate-barbershop").value = rates.barbershopRateKes;
    document.getElementById("rate-charging").value = rates.phoneChargingRateKes;

    renderReportsSection();
    renderStockTable();
    renderRestockHistory();
  }

  function updateKillSwitchLabel(locked) {
    const lbl = document.getElementById("kill-switch-status");
    if (locked) {
      lbl.textContent = "PAUSED — Manager Access Locked";
      lbl.className = "text-xs text-danger font-semibold";
    } else {
      lbl.textContent = "Branch Active (Normal Access)";
      lbl.className = "text-xs text-emerald";
    }
  }

  document.getElementById("branch-switcher").addEventListener("change", async function (e) {
    activeBranchId = e.target.value;
    await loadBranchData();
  });

  document.getElementById("kill-switch-toggle").addEventListener("change", async function (e) {
    const locked = e.target.checked;
    try {
      await SVC.setBranchKillSwitch(activeBranchId, locked);
      updateKillSwitchLabel(locked);
      UI.showToast(
        locked
          ? "Master Kill-Switch ENABLED: " + activeBranch.branchName + " locked."
          : "Master Kill-Switch DISABLED: " + activeBranch.branchName + " active.",
        locked ? "error" : "success"
      );
    } catch (err) {
      e.target.checked = !locked;
      UI.showToast(err.message || "Failed to toggle Kill-Switch.", "error");
    }
  });

  // Top Admin Tabs
  document.querySelectorAll("[data-admin-tab]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll("[data-admin-tab]").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      const target = btn.getAttribute("data-admin-tab");
      ["reports", "stock", "settings"].forEach(function (t) {
        document.getElementById("tab-" + t).classList.toggle("hidden", t !== target);
      });
    });
  });

  // ---------- Reports Filtering, Margin, Override & Export ----------
  function getFilteredReports() {
    const mode = document.getElementById("filter-mode").value;
    if (mode === "week") {
      const w = document.getElementById("filter-week").value;
      const range = getWeekRangeFromIso(w);
      if (!range) return { label: "Weekly Report", rows: [] };
      return {
        label: "Weekly Report (" + range.start + " to " + range.end + ")",
        rows: allReports.filter(function (r) {
          return r.date >= range.start && r.date <= range.end;
        })
      };
    }
    if (mode === "day") {
      const d = document.getElementById("filter-day").value;
      return {
        label: "Daily Report (" + d + ")",
        rows: allReports.filter(function (r) { return r.date === d; })
      };
    }
    if (mode === "month") {
      const m = document.getElementById("filter-month").value;
      return {
        label: "Monthly Report (" + m + ")",
        rows: allReports.filter(function (r) { return String(r.date || "").startsWith(m); })
      };
    }
    if (mode === "year") {
      const y = document.getElementById("filter-year").value;
      return {
        label: "Annual Report (" + y + ")",
        rows: allReports.filter(function (r) { return String(r.date || "").startsWith(y); })
      };
    }
    return { label: "All Recorded Dates", rows: allReports.slice() };
  }

  function renderCompanyCharts(rows, retailAmt, barberAmt, chargingAmt, periodLabel) {
    const trendWrap = document.getElementById("trend-chart-wrap");
    const mixWrap = document.getElementById("mix-chart-wrap");
    const topWrap = document.getElementById("top-items-wrap");
    if (!trendWrap || !mixWrap || !topWrap) return;

    document.getElementById("trend-chart-subtitle").textContent = periodLabel;

    // 1. Stacked Bar Chart by Date (chronological)
    const sorted = rows.slice().sort(function (a, b) {
      return String(a.date).localeCompare(String(b.date));
    });

    if (!sorted.length) {
      trendWrap.innerHTML = `<div class="text-sm text-muted" style="padding:24px 0;text-align:center;">No report data in this period to graph yet.</div>`;
    } else {
      const maxVal = Math.max(
        1,
        ...sorted.map(function (r) {
          const t = r.totals || SVC.computeReportTotals(r);
          return Number(t.grandTotal) || 0;
        })
      );

      const width = 560;
      const height = 210;
      const padL = 12, padR = 12, padT = 16, padB = 34;
      const plotH = height - padT - padB;
      const barSlot = (width - padL - padR) / sorted.length;
      const barW = Math.min(38, Math.max(10, barSlot * 0.62));

      const barsSvg = sorted.map(function (r, idx) {
        const t = r.totals || SVC.computeReportTotals(r);
        const rVal = Number(t.retailAmount) || 0;
        const bVal = Number(t.barbershopAmount) || 0;
        const cVal = Number(t.phoneChargingAmount) || 0;
        const total = rVal + bVal + cVal;

        const rH = (rVal / maxVal) * plotH;
        const bH = (bVal / maxVal) * plotH;
        const cH = (cVal / maxVal) * plotH;

        const x = padL + idx * barSlot + (barSlot - barW) / 2;
        const yRetail = padT + plotH - rH;
        const yBarber = yRetail - bH;
        const yCharge = yBarber - cH;
        const label = String(r.date || "").slice(5); // MM-DD

        return `
          <g>
            <title>${SVC.escapeHtml(r.date)}: ${SVC.formatKes(total)} (Retail ${SVC.formatKes(rVal)}, Kinyozi ${SVC.formatKes(bVal)}, Charging ${SVC.formatKes(cVal)})</title>
            <rect x="${x.toFixed(1)}" y="${yRetail.toFixed(1)}" width="${barW.toFixed(1)}" height="${rH.toFixed(1)}" rx="2" fill="#D4AF37" />
            <rect x="${x.toFixed(1)}" y="${yBarber.toFixed(1)}" width="${barW.toFixed(1)}" height="${bH.toFixed(1)}" rx="2" fill="#10B981" />
            <rect x="${x.toFixed(1)}" y="${yCharge.toFixed(1)}" width="${barW.toFixed(1)}" height="${cH.toFixed(1)}" rx="2" fill="#38BDF8" />
            ${sorted.length <= 16 || idx % 2 === 0 ? `<text x="${(x + barW / 2).toFixed(1)}" y="${height - 10}" text-anchor="middle" fill="#94A3B8" font-size="10" font-family="monospace">${SVC.escapeHtml(label)}</text>` : ""}
          </g>
        `;
      }).join("");

      trendWrap.innerHTML = `
        <svg viewBox="0 0 ${width} ${height}" style="width:100%;height:auto;display:block;" role="img" aria-label="Revenue Trend Bar Chart">
          <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="rgba(255,255,255,0.16)" stroke-width="1" />
          ${barsSvg}
        </svg>
      `;
    }

    // 2. Revenue Mix Donut Chart
    const totalMix = retailAmt + barberAmt + chargingAmt;
    if (totalMix <= 0) {
      mixWrap.innerHTML = `<div class="text-sm text-muted" style="padding:20px 0;text-align:center;">No revenue recorded in this period.</div>`;
    } else {
      const rPct = Math.round((retailAmt / totalMix) * 100);
      const bPct = Math.round((barberAmt / totalMix) * 100);
      const cPct = Math.max(0, 100 - rPct - bPct);

      const R = 44;
      const C = 2 * Math.PI * R;
      const rLen = (retailAmt / totalMix) * C;
      const bLen = (barberAmt / totalMix) * C;
      const cLen = (chargingAmt / totalMix) * C;

      mixWrap.innerHTML = `
        <div class="donut-row">
          <svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label="Revenue Mix Donut Chart">
            <circle cx="60" cy="60" r="${R}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="16" />
            <circle cx="60" cy="60" r="${R}" fill="none" stroke="#D4AF37" stroke-width="16"
              stroke-dasharray="${rLen.toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="0" transform="rotate(-90 60 60)" />
            <circle cx="60" cy="60" r="${R}" fill="none" stroke="#10B981" stroke-width="16"
              stroke-dasharray="${bLen.toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-rLen).toFixed(2)}" transform="rotate(-90 60 60)" />
            <circle cx="60" cy="60" r="${R}" fill="none" stroke="#38BDF8" stroke-width="16"
              stroke-dasharray="${cLen.toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-(rLen + bLen)).toFixed(2)}" transform="rotate(-90 60 60)" />
          </svg>
          <div style="flex:1;min-width:160px;display:flex;flex-direction:column;gap:6px;font-size:0.84rem;">
            <div style="display:flex;justify-content:space-between;">
              <span><span class="legend-dot" style="background:var(--gold);"></span>Retail</span>
              <strong class="font-mono">${rPct}% (${SVC.formatKes(retailAmt)})</strong>
            </div>
            <div style="display:flex;justify-content:space-between;">
              <span><span class="legend-dot" style="background:var(--emerald);"></span>Barbershop</span>
              <strong class="font-mono">${bPct}% (${SVC.formatKes(barberAmt)})</strong>
            </div>
            <div style="display:flex;justify-content:space-between;">
              <span><span class="legend-dot" style="background:var(--info);"></span>Charging</span>
              <strong class="font-mono">${cPct}% (${SVC.formatKes(chargingAmt)})</strong>
            </div>
          </div>
        </div>
      `;
    }

    // 3. Top Selling Retail Items in Period
    const itemAgg = {};
    rows.forEach(function (r) {
      (r.retailItems || []).forEach(function (it) {
        if (!itemAgg[it.itemId]) {
          itemAgg[it.itemId] = { name: it.name, qty: 0, amount: 0 };
        }
        itemAgg[it.itemId].qty += Number(it.qty) || 0;
        itemAgg[it.itemId].amount += Number(it.lineTotal) || 0;
      });
    });
    const topItems = Object.values(itemAgg)
      .sort(function (a, b) { return b.amount - a.amount; })
      .slice(0, 4);

    topWrap.innerHTML = topItems.length
      ? `<div class="text-xs text-muted mb-1 font-semibold">Top Selling Stock Items (Period)</div>` +
        topItems.map(function (it) {
          return `<div style="display:flex;justify-content:space-between;font-size:0.82rem;padding:4px 0;border-bottom:1px solid var(--border-subtle);">
            <span>${SVC.escapeHtml(it.name)} <span class="text-muted">(${SVC.roundQty(it.qty)})</span></span>
            <span class="font-mono text-gold">${SVC.formatKes(it.amount)}</span>
          </div>`;
        }).join("")
      : `<div class="text-xs text-muted">Top-selling retail items will appear here once sales are recorded.</div>`;
  }

  function renderReportsSection() {
    const res = getFilteredReports();
    const rows = res.rows;

    document.getElementById("print-period-label").textContent = res.label;
    document.getElementById("print-generated-at").textContent = "Generated: " + new Date().toLocaleString();

    let totalRev = 0, totalCash = 0, totalMpesa = 0;
    let retailAmt = 0, retailUnits = 0, retailCost = 0;
    let barberAmt = 0, barberCount = 0;
    let chargingAmt = 0, chargingCount = 0;

    rows.forEach(function (r) {
      const t = r.totals || SVC.computeReportTotals(r);
      totalRev += Number(t.grandTotal) || 0;
      totalCash += Number(t.totalCash) || 0;
      totalMpesa += Number(t.totalMpesa) || 0;
      retailAmt += Number(t.retailAmount) || 0;
      retailUnits += Number(t.retailUnits) || 0;
      barberAmt += Number(t.barbershopAmount) || 0;
      barberCount += Number(t.barbershopCount) || 0;
      chargingAmt += Number(t.phoneChargingAmount) || 0;
      chargingCount += Number(t.phoneChargingCount) || 0;

      (r.retailItems || []).forEach(function (it) {
        const c = costsMap[it.itemId];
        if (c && c.buyingPrice) {
          retailCost += (Number(it.qty) || 0) * (Number(c.buyingPrice) || 0);
        }
      });
    });

    document.getElementById("rep-kpi-total").textContent = SVC.formatKes(totalRev);
    document.getElementById("rep-kpi-split").textContent =
      "Cash " + SVC.formatKes(totalCash) + " • M-Pesa " + SVC.formatKes(totalMpesa);

    document.getElementById("rep-kpi-retail").textContent = SVC.formatKes(retailAmt);
    document.getElementById("rep-kpi-retail-qty").textContent =
      SVC.roundQty(retailUnits) + " units across " + rows.length + " reports";

    document.getElementById("rep-kpi-barber").textContent = SVC.formatKes(barberAmt);
    document.getElementById("rep-kpi-barber-qty").textContent = barberCount + " customers served";

    document.getElementById("rep-kpi-charging").textContent = SVC.formatKes(chargingAmt);
    document.getElementById("rep-kpi-charging-qty").textContent = chargingCount + " phones charged";

    document.getElementById("rep-retail-margin").textContent = SVC.formatKes(SVC.roundMoney(retailAmt - retailCost));
    renderCompanyCharts(rows, retailAmt, barberAmt, chargingAmt, res.label);

    const tbody = document.getElementById("admin-reports-tbody");
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-muted">No daily reports found for ${SVC.escapeHtml(res.label)}.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map(function (r) {
      const t = r.totals || SVC.computeReportTotals(r);
      const isOverridden = r.adminOverride && r.adminOverride.overridden;
      return `
        <tr>
          <td class="font-mono font-semibold">${SVC.escapeHtml(r.date)}</td>
          <td>
            <span class="badge badge-emerald">Locked</span>
            ${isOverridden ? `<span class="badge badge-gold">Admin Override</span>` : ""}
          </td>
          <td class="font-mono">${t.retailUnits} units / ${SVC.formatKes(t.retailAmount)}</td>
          <td class="font-mono">${t.barbershopCount} / ${SVC.formatKes(t.barbershopAmount)}</td>
          <td class="font-mono">${t.phoneChargingCount} / ${SVC.formatKes(t.phoneChargingAmount)}</td>
          <td class="font-mono text-xs">${SVC.formatKes(t.totalCash)} / ${SVC.formatKes(t.totalMpesa)}</td>
          <td class="font-mono font-bold text-emerald">${SVC.formatKes(t.grandTotal)}</td>
          <td class="no-print">
            <button type="button" class="btn btn-gold btn-sm override-btn" data-date="${SVC.escapeHtml(r.date)}">
              Edit / Override
            </button>
          </td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll(".override-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const d = btn.getAttribute("data-date");
        const rep = allReports.find(function (x) { return x.date === d; });
        if (rep) openOverrideModal(rep);
      });
    });
  }

  document.getElementById("filter-mode").addEventListener("change", function (e) {
    const mode = e.target.value;
    document.getElementById("filter-week-wrap").classList.toggle("hidden", mode !== "week");
    document.getElementById("filter-day-wrap").classList.toggle("hidden", mode !== "day");
    document.getElementById("filter-month-wrap").classList.toggle("hidden", mode !== "month");
    document.getElementById("filter-year-wrap").classList.toggle("hidden", mode !== "year");
    renderReportsSection();
  });
  ["filter-week", "filter-day", "filter-month", "filter-year"].forEach(function (id) {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", renderReportsSection);
  });

  // ---------- Override Modal ----------
  function openOverrideModal(report) {
    document.getElementById("override-title").textContent = "Edit / Override Report — " + report.date;
    const barber = report.barbershop || {};
    const charging = report.phoneCharging || {};
    const draft = {
      retailItems: (report.retailItems || []).map(function (it) { return Object.assign({}, it); }),
      retailCash: Number(report.retailCash) || 0,
      retailMpesa: Number(report.retailMpesa) || 0,
      barberCount: Number(barber.count) || 0,
      barberCash: Number(barber.cashAmount) || 0,
      barberMpesa: Number(barber.mpesaAmount) || 0,
      chargingCount: Number(charging.count) || 0,
      chargingCash: Number(charging.cashAmount) || 0,
      chargingMpesa: Number(charging.mpesaAmount) || 0,
      reason: (report.adminOverride && report.adminOverride.reason) || "",
      notes: report.notes || ""
    };

    const itemOptions = inventory.map(function (it) {
      return `<option value="${SVC.escapeHtml(it.id)}">${SVC.escapeHtml(it.name)} (Stock: ${it.qty}, ${SVC.formatKes(it.sellingPrice)})</option>`;
    }).join("");

    document.getElementById("override-body").innerHTML = `
      <div class="table-wrap mb-3">
        <table>
          <thead>
            <tr><th>Item</th><th>Qty Sold</th><th>Unit Price</th><th>Line Total</th><th></th></tr>
          </thead>
          <tbody id="ov-retail-tbody"></tbody>
        </table>
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px;">
        <select id="ov-add-select" class="select input-sm" style="flex:1;min-width:220px;">${itemOptions}</select>
        <button type="button" id="ov-add-btn" class="btn btn-secondary btn-sm">+ Add Item to Report</button>
      </div>

      <div class="grid grid-2 mb-3">
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Retail Cash (KES)</label>
          <input type="number" id="ov-retail-cash" class="input input-sm font-mono" value="${draft.retailCash}" min="0" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Retail M-Pesa (KES)</label>
          <input type="number" id="ov-retail-mpesa" class="input input-sm font-mono" value="${draft.retailMpesa}" min="0" />
        </div>
      </div>

      <div class="grid grid-3 mb-3">
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Barbershop Customers</label>
          <input type="number" id="ov-barber-count" class="input input-sm font-mono" value="${draft.barberCount}" min="0" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Barbershop Cash (KES)</label>
          <input type="number" id="ov-barber-cash" class="input input-sm font-mono" value="${draft.barberCash}" min="0" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Barbershop M-Pesa (KES)</label>
          <input type="number" id="ov-barber-mpesa" class="input input-sm font-mono" value="${draft.barberMpesa}" min="0" />
        </div>
      </div>

      <div class="grid grid-3 mb-3">
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Phones Charged</label>
          <input type="number" id="ov-charging-count" class="input input-sm font-mono" value="${draft.chargingCount}" min="0" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Charging Cash (KES)</label>
          <input type="number" id="ov-charging-cash" class="input input-sm font-mono" value="${draft.chargingCash}" min="0" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Charging M-Pesa (KES)</label>
          <input type="number" id="ov-charging-mpesa" class="input input-sm font-mono" value="${draft.chargingMpesa}" min="0" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Admin Override Reason</label>
        <input type="text" id="ov-reason" class="input input-sm" placeholder="e.g. Corrected M-Pesa amount / item quantity" value="${SVC.escapeHtml(draft.reason)}" required />
      </div>

      <div class="form-group">
        <label class="form-label">Notes</label>
        <textarea id="ov-notes" class="textarea">${SVC.escapeHtml(draft.notes)}</textarea>
      </div>

      <button type="button" id="ov-save-btn" class="btn btn-gold btn-block">Save Admin Override &amp; Adjust Stock</button>
    `;

    function renderOverrideRetailRows() {
      const tbody = document.getElementById("ov-retail-tbody");
      tbody.innerHTML = draft.retailItems.map(function (it, idx) {
        return `
          <tr>
            <td>${SVC.escapeHtml(it.name)}</td>
            <td><input type="number" class="input input-sm font-mono ov-qty" data-idx="${idx}" step="0.5" min="0" value="${it.qty}" style="width:90px;" /></td>
            <td><input type="number" class="input input-sm font-mono ov-price" data-idx="${idx}" step="1" min="0" value="${it.sellingPrice}" style="width:100px;" /></td>
            <td class="font-mono ov-line-total">${SVC.formatKes((Number(it.qty) || 0) * (Number(it.sellingPrice) || 0))}</td>
            <td><button type="button" class="btn btn-danger btn-sm ov-remove" data-idx="${idx}">Remove</button></td>
          </tr>
        `;
      }).join("") || `<tr><td colspan="5" class="text-muted">No retail items.</td></tr>`;

      tbody.querySelectorAll(".ov-qty").forEach(function (inp) {
        inp.addEventListener("change", function () {
          const i = Number(inp.getAttribute("data-idx"));
          draft.retailItems[i].qty = Number(inp.value) || 0;
          renderOverrideRetailRows();
        });
      });
      tbody.querySelectorAll(".ov-price").forEach(function (inp) {
        inp.addEventListener("change", function () {
          const i = Number(inp.getAttribute("data-idx"));
          draft.retailItems[i].sellingPrice = Number(inp.value) || 0;
          renderOverrideRetailRows();
        });
      });
      tbody.querySelectorAll(".ov-remove").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const i = Number(btn.getAttribute("data-idx"));
          draft.retailItems.splice(i, 1);
          renderOverrideRetailRows();
        });
      });
    }

    document.getElementById("ov-add-btn").addEventListener("click", function () {
      const id = document.getElementById("ov-add-select").value;
      const found = inventory.find(function (x) { return x.id === id; });
      if (!found) return;
      const existing = draft.retailItems.find(function (x) { return x.itemId === id; });
      if (existing) {
        existing.qty = SVC.roundQty(Number(existing.qty) + 1);
      } else {
        draft.retailItems.push({
          itemId: found.id,
          name: found.name,
          section: found.section,
          sectionLabel: found.sectionLabel,
          unit: found.unit,
          qty: 1,
          sellingPrice: Number(found.sellingPrice) || 0
        });
      }
      renderOverrideRetailRows();
    });

    document.getElementById("ov-save-btn").addEventListener("click", async function () {
      const reason = document.getElementById("ov-reason").value.trim() || "Owner Admin adjustment";
      const updatedPayload = {
        retailItems: draft.retailItems,
        retailCash: Number(document.getElementById("ov-retail-cash").value) || 0,
        retailMpesa: Number(document.getElementById("ov-retail-mpesa").value) || 0,
        barbershop: {
          count: Number(document.getElementById("ov-barber-count").value) || 0,
          cashAmount: Number(document.getElementById("ov-barber-cash").value) || 0,
          mpesaAmount: Number(document.getElementById("ov-barber-mpesa").value) || 0
        },
        phoneCharging: {
          count: Number(document.getElementById("ov-charging-count").value) || 0,
          cashAmount: Number(document.getElementById("ov-charging-cash").value) || 0,
          mpesaAmount: Number(document.getElementById("ov-charging-mpesa").value) || 0
        },
        notes: document.getElementById("ov-notes").value
      };

      try {
        await SVC.adminOverrideReport(activeBranchId, report.date, updatedPayload, adminUser, reason);
        document.getElementById("override-modal").classList.add("hidden");
        UI.showToast("Report " + report.date + " overridden & stock adjusted!", "success");
        await loadBranchData();
      } catch (err) {
        UI.showToast(err.message || "Override failed.", "error");
      }
    });

    renderOverrideRetailRows();
    document.getElementById("override-modal").classList.remove("hidden");
  }

  document.getElementById("close-override-btn").addEventListener("click", function () {
    document.getElementById("override-modal").classList.add("hidden");
  });

  // ---------- CSV & Print/PDF Export ----------
  document.getElementById("export-csv-btn").addEventListener("click", function () {
    const res = getFilteredReports();
    const mgr = (activeBranch && activeBranch.managerName) || "Denis Mutinda";
    const phone = (activeBranch && activeBranch.managerPhone) || "+254740718433";

    function csvCell(v) {
      const s = String(v === null || v === undefined ? "" : v);
      return '"' + s.replace(/"/g, '""') + '"';
    }

    const lines = [
      ["Company", CFG.brandFullName],
      ["Official Logo URL", CFG.logoUrl],
      ["Branch", (activeBranch && activeBranch.branchName) || activeBranchId],
      ["Manager", mgr + " (" + phone + ")"],
      ["Report Period", res.label],
      ["Exported At", new Date().toISOString()],
      [],
      [
        "Date",
        "Status",
        "Admin Override",
        "Retail Units",
        "Retail Amount (KES)",
        "Barbershop Customers",
        "Barbershop Amount (KES)",
        "Phones Charged",
        "Phone Charging Amount (KES)",
        "Cash Total (KES)",
        "M-Pesa Total (KES)",
        "Grand Total (KES)",
        "Retail Items Sold"
      ]
    ];

    res.rows.forEach(function (r) {
      const t = r.totals || SVC.computeReportTotals(r);
      const itemsText = (r.retailItems || []).map(function (it) {
        return `${it.name} x${it.qty} @${it.sellingPrice}`;
      }).join("; ");
      lines.push([
        r.date,
        r.status,
        (r.adminOverride && r.adminOverride.overridden) ? ("Yes (" + (r.adminOverride.reason || "") + ")") : "No",
        t.retailUnits,
        t.retailAmount,
        t.barbershopCount,
        t.barbershopAmount,
        t.phoneChargingCount,
        t.phoneChargingAmount,
        t.totalCash,
        t.totalMpesa,
        t.grandTotal,
        itemsText
      ]);
    });

    const csvString = "\uFEFF" + lines.map(function (row) {
      return row.map(csvCell).join(",");
    }).join("\r\n");

    const blob = new Blob([csvString], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `KNR_${activeBranchId}_${res.label.replace(/[^a-z0-9]+/gi, "_")}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    UI.showToast("Branded CSV report exported.", "success");
  });

  document.getElementById("print-pdf-btn").addEventListener("click", function () {
    window.print();
  });

  // ---------- Stock & Pricing Control ----------
  const dirtyStockIds = new Set();

  function renderStockTable() {
    const q = (document.getElementById("admin-stock-search").value || "").trim().toLowerCase();
    const onlyUnpriced = document.getElementById("only-missing-price").checked;

    const filtered = inventory.filter(function (it) {
      if (it.section !== activeStockSection) return false;
      if (onlyUnpriced && Number(it.sellingPrice) > 0) return false;
      if (!q) return true;
      const c = costsMap[it.id] || {};
      return (
        String(it.name || "").toLowerCase().includes(q) ||
        String(it.category || "").toLowerCase().includes(q) ||
        String(c.supplier || "").toLowerCase().includes(q)
      );
    });

    const tbody = document.getElementById("admin-stock-tbody");
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-muted">No matching items in this section.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(function (it) {
      const cost = costsMap[it.id] || {};
      const buy = Number(cost.buyingPrice) || 0;
      const sell = Number(it.sellingPrice) || 0;
      const margin = sell > 0 && buy > 0 ? SVC.roundMoney(sell - buy) : null;
      const marginPct = margin !== null && buy > 0 ? Math.round((margin / buy) * 100) : null;

      const dateAddedLabel = it.dateAdded || "Initial Stock";
      const restockLabel = it.lastRestockedDate ? " • Restocked: " + it.lastRestockedDate : "";

      return `
        <tr data-item-id="${SVC.escapeHtml(it.id)}">
          <td class="font-mono text-xs">${it.itemNo || "-"}</td>
          <td>
            <div class="font-semibold">${SVC.escapeHtml(it.name)}</div>
            <div class="text-xs text-muted">${SVC.escapeHtml(it.category || "")}${cost.supplier ? " • " + SVC.escapeHtml(cost.supplier) : ""}</div>
            <div class="text-xs font-mono text-gold">Added: ${SVC.escapeHtml(dateAddedLabel)}${SVC.escapeHtml(restockLabel)}</div>
          </td>
          <td class="text-xs">${SVC.escapeHtml(it.unit || "pcs")}</td>
          <td class="font-mono">${buy > 0 ? SVC.formatKes(buy) : "-"}</td>
          <td>
            <input
              type="number"
              class="input input-sm font-mono admin-sell-input"
              data-id="${SVC.escapeHtml(it.id)}"
              min="0"
              step="1"
              value="${sell}"
              style="width:110px;"
            />
          </td>
          <td class="font-mono text-xs ${margin !== null && margin >= 0 ? "text-emerald" : "text-muted"}">
            ${margin !== null ? SVC.formatKes(margin) + " (" + marginPct + "%)" : "Pending"}
          </td>
          <td>
            <input
              type="number"
              class="input input-sm font-mono admin-qty-input"
              data-id="${SVC.escapeHtml(it.id)}"
              min="0"
              step="0.5"
              value="${it.qty}"
              style="width:90px;"
            />
          </td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll(".admin-sell-input").forEach(function (inp) {
      inp.addEventListener("input", function () {
        const id = inp.getAttribute("data-id");
        const item = inventory.find(function (x) { return x.id === id; });
        if (item) {
          item.sellingPrice = Number(inp.value) || 0;
          dirtyStockIds.add(id);
        }
      });
      inp.addEventListener("change", async function () {
        const id = inp.getAttribute("data-id");
        const item = inventory.find(function (x) { return x.id === id; });
        if (!item) return;
        item.sellingPrice = Number(inp.value) || 0;
        try {
          await SVC.adminBatchUpdateInventory(activeBranchId, [
            { id: id, sellingPrice: item.sellingPrice, qty: Number(item.qty) || 0 }
          ]);
          dirtyStockIds.delete(id);
          const row = inp.closest("tr");
          const cost = costsMap[id] || {};
          const buy = Number(cost.buyingPrice) || 0;
          if (row && row.children[5]) {
            const margin = item.sellingPrice > 0 && buy > 0 ? SVC.roundMoney(item.sellingPrice - buy) : null;
            const marginPct = margin !== null && buy > 0 ? Math.round((margin / buy) * 100) : null;
            row.children[5].className = "font-mono text-xs " + (margin !== null && margin >= 0 ? "text-emerald" : "text-muted");
            row.children[5].textContent = margin !== null ? SVC.formatKes(margin) + " (" + marginPct + "%)" : "Pending";
          }
          UI.showToast("Saved price for " + item.name, "success");
        } catch (err) {
          UI.showToast(err.message || "Could not save price.", "error");
        }
      });
    });

    tbody.querySelectorAll(".admin-qty-input").forEach(function (inp) {
      inp.addEventListener("input", function () {
        const id = inp.getAttribute("data-id");
        const item = inventory.find(function (x) { return x.id === id; });
        if (item) {
          item.qty = Number(inp.value) || 0;
          dirtyStockIds.add(id);
        }
      });
      inp.addEventListener("change", async function () {
        const id = inp.getAttribute("data-id");
        const item = inventory.find(function (x) { return x.id === id; });
        if (!item) return;
        item.qty = Number(inp.value) || 0;
        try {
          await SVC.adminBatchUpdateInventory(activeBranchId, [
            { id: id, sellingPrice: Number(item.sellingPrice) || 0, qty: item.qty }
          ]);
          dirtyStockIds.delete(id);
          UI.showToast("Saved quantity for " + item.name, "success");
        } catch (err) {
          UI.showToast(err.message || "Could not save quantity.", "error");
        }
      });
    });
  }

  document.querySelectorAll("[data-stock-tab]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll("[data-stock-tab]").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      activeStockSection = btn.getAttribute("data-stock-tab");
      renderStockTable();
    });
  });

  document.getElementById("admin-stock-search").addEventListener("input", renderStockTable);
  document.getElementById("only-missing-price").addEventListener("change", renderStockTable);

  document.getElementById("apply-markup-btn").addEventListener("click", function () {
    const pct = Number(document.getElementById("markup-pct-input").value) || 0;
    let updated = 0;
    inventory.forEach(function (it) {
      if (it.section !== activeStockSection) return;
      if ((Number(it.sellingPrice) || 0) > 0) return;
      const cost = costsMap[it.id];
      const buy = cost ? Number(cost.buyingPrice) || 0 : 0;
      if (buy > 0) {
        const raw = buy * (1 + pct / 100);
        it.sellingPrice = Math.max(5, Math.ceil(raw / 5) * 5);
        dirtyStockIds.add(it.id);
        updated++;
      }
    });
    renderStockTable();
    UI.showToast(
      updated
        ? "Filled " + updated + " unpriced items (+ " + pct + "% markup). Click 'Save All Price & Qty Edits' to persist."
        : "No unpriced items with buying cost in this section.",
      "info"
    );
  });

  document.getElementById("save-all-stock-btn").addEventListener("click", async function () {
    const updates = [];
    if (dirtyStockIds.size > 0) {
      inventory.forEach(function (it) {
        if (dirtyStockIds.has(it.id)) {
          updates.push({ id: it.id, sellingPrice: Number(it.sellingPrice) || 0, qty: Number(it.qty) || 0 });
        }
      });
    } else {
      const qtyInputs = {};
      document.querySelectorAll(".admin-qty-input").forEach(function (inp) {
        qtyInputs[inp.getAttribute("data-id")] = Number(inp.value) || 0;
      });
      document.querySelectorAll(".admin-sell-input").forEach(function (inp) {
        const id = inp.getAttribute("data-id");
        const sell = Number(inp.value) || 0;
        const qty = qtyInputs[id] !== undefined ? qtyInputs[id] : 0;
        updates.push({ id: id, sellingPrice: sell, qty: qty });
      });
    }

    if (!updates.length) {
      UI.showToast("No pending stock or price edits to save.", "info");
      return;
    }

    try {
      const count = await SVC.adminBatchUpdateInventory(activeBranchId, updates);
      dirtyStockIds.clear();
      inventory = await SVC.getInventory(activeBranchId);
      renderStockTable();
      UI.showToast("Saved Selling Prices & Stock Quantities for " + count + " items.", "success");
    } catch (err) {
      UI.showToast(err.message || "Failed to save stock updates.", "error");
    }
  });

  // ---------- Restock Orders & CSV Import ----------
  function renderRestockHistory() {
    const tbody = document.getElementById("restock-history-tbody");
    if (!tbody) return;
    const monthFilter = document.getElementById("restock-month-filter").value;
    const filtered = monthFilter
      ? restockOrders.filter(function (o) { return String(o.date || "").startsWith(monthFilter); })
      : restockOrders;

    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-muted">No restock orders recorded${monthFilter ? " for " + SVC.escapeHtml(monthFilter) : ""}.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(function (o) {
      const summary = (o.items || []).slice(0, 3).map(function (it) {
        return `${it.name} (+${it.addedQty})`;
      }).join(", ") + ((o.items || []).length > 3 ? ` +${o.items.length - 3} more` : "");

      return `
        <tr>
          <td class="font-mono font-semibold">${SVC.escapeHtml(o.date)}</td>
          <td>
            <div>${SVC.escapeHtml(o.supplier || "Supplier")}</div>
            ${o.receiptNo ? `<div class="text-xs text-muted font-mono">${SVC.escapeHtml(o.receiptNo)}</div>` : ""}
          </td>
          <td class="text-xs">${SVC.escapeHtml(summary)}</td>
          <td class="font-mono text-emerald">+${o.totalUnitsAdded || 0}</td>
          <td class="font-mono font-bold text-gold">${SVC.formatKes(o.totalOrderCost || 0)}</td>
        </tr>
      `;
    }).join("");
  }

  const restockMonthEl = document.getElementById("restock-month-filter");
  if (restockMonthEl) {
    restockMonthEl.value = today.slice(0, 7);
    restockMonthEl.addEventListener("change", renderRestockHistory);
  }

  const exportRestockBtn = document.getElementById("export-restock-csv-btn");
  if (exportRestockBtn) {
    exportRestockBtn.addEventListener("click", function () {
      const lines = [["Date", "Supplier", "ReceiptNo", "Item", "Section", "AddedQty", "BuyingPrice", "LineCost", "SellingPrice"]];
      restockOrders.forEach(function (o) {
        (o.items || []).forEach(function (it) {
          lines.push([o.date, o.supplier, o.receiptNo, it.name, it.section, it.addedQty, it.buyingPrice, it.lineCost, it.sellingPrice]);
        });
      });
      const csv = "\uFEFF" + lines.map(function (r) {
        return r.map(function (v) { return '"' + String(v || "").replace(/"/g, '""') + '"'; }).join(",");
      }).join("\r\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `KNR_${activeBranchId}_Restock_Orders.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });
  }

  let restockDraft = [];
  function renderRestockDraft() {
    const tbody = document.getElementById("restock-draft-tbody");
    if (!tbody) return;
    if (!restockDraft.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-muted">Pick an existing item, add a new item row, or import a CSV above.</td></tr>`;
      document.getElementById("restock-total-cost").textContent = "KES 0";
      return;
    }

    let totalCost = 0;
    tbody.innerHTML = restockDraft.map(function (row, idx) {
      totalCost += (Number(row.addedQty) || 0) * (Number(row.buyingPrice) || 0);
      return `
        <tr>
          <td><input type="text" class="input input-sm rs-name" data-idx="${idx}" value="${SVC.escapeHtml(row.name)}" ${row.itemId ? "readonly" : ""} style="min-width:150px;" /></td>
          <td>
            <select class="select input-sm rs-sec" data-idx="${idx}" ${row.itemId ? "disabled" : ""} style="min-width:130px;">
              <option value="moto_hardware" ${row.section === "moto_hardware" ? "selected" : ""}>Moto &amp; Hardware</option>
              <option value="mobile_tech" ${row.section === "mobile_tech" ? "selected" : ""}>Mobile &amp; Tech</option>
              <option value="lifestyle_sundries" ${row.section === "lifestyle_sundries" ? "selected" : ""}>Lifestyle &amp; Sundries</option>
            </select>
          </td>
          <td><input type="number" class="input input-sm font-mono rs-qty" data-idx="${idx}" min="0" step="0.5" value="${row.addedQty}" style="width:76px;" /></td>
          <td><input type="number" class="input input-sm font-mono rs-buy" data-idx="${idx}" min="0" step="1" value="${row.buyingPrice}" style="width:86px;" /></td>
          <td><input type="number" class="input input-sm font-mono rs-sell" data-idx="${idx}" min="0" step="1" value="${row.sellingPrice}" style="width:86px;" /></td>
          <td><button type="button" class="btn btn-danger btn-sm rs-del" data-idx="${idx}">&times;</button></td>
        </tr>
      `;
    }).join("");

    document.getElementById("restock-total-cost").textContent = SVC.formatKes(SVC.roundMoney(totalCost));

    tbody.querySelectorAll(".rs-name").forEach(function (el) {
      el.addEventListener("input", function () { restockDraft[Number(el.dataset.idx)].name = el.value; });
    });
    tbody.querySelectorAll(".rs-sec").forEach(function (el) {
      el.addEventListener("change", function () { restockDraft[Number(el.dataset.idx)].section = el.value; });
    });
    tbody.querySelectorAll(".rs-qty").forEach(function (el) {
      el.addEventListener("input", function () {
        restockDraft[Number(el.dataset.idx)].addedQty = Number(el.value) || 0;
        let t = 0;
        restockDraft.forEach(function (r) { t += (Number(r.addedQty) || 0) * (Number(r.buyingPrice) || 0); });
        document.getElementById("restock-total-cost").textContent = SVC.formatKes(SVC.roundMoney(t));
      });
    });
    tbody.querySelectorAll(".rs-buy").forEach(function (el) {
      el.addEventListener("input", function () {
        restockDraft[Number(el.dataset.idx)].buyingPrice = Number(el.value) || 0;
        let t = 0;
        restockDraft.forEach(function (r) { t += (Number(r.addedQty) || 0) * (Number(r.buyingPrice) || 0); });
        document.getElementById("restock-total-cost").textContent = SVC.formatKes(SVC.roundMoney(t));
      });
    });
    tbody.querySelectorAll(".rs-sell").forEach(function (el) {
      el.addEventListener("input", function () { restockDraft[Number(el.dataset.idx)].sellingPrice = Number(el.value) || 0; });
    });
    tbody.querySelectorAll(".rs-del").forEach(function (el) {
      el.addEventListener("click", function () {
        restockDraft.splice(Number(el.dataset.idx), 1);
        renderRestockDraft();
      });
    });
  }

  const openRestockBtn = document.getElementById("open-restock-btn");
  if (openRestockBtn) {
    openRestockBtn.addEventListener("click", function () {
      document.getElementById("restock-date").value = SVC.getTodayDateKey();
      document.getElementById("restock-supplier").value = "";
      document.getElementById("restock-receipt").value = "";
      document.getElementById("restock-existing-select").innerHTML = inventory.map(function (it) {
        return `<option value="${SVC.escapeHtml(it.id)}">${SVC.escapeHtml(it.name)} (Cur: ${it.qty})</option>`;
      }).join("");
      restockDraft = [];
      renderRestockDraft();
      document.getElementById("restock-modal").classList.remove("hidden");
    });

    document.getElementById("close-restock-btn").addEventListener("click", function () {
      document.getElementById("restock-modal").classList.add("hidden");
    });

    document.getElementById("restock-add-existing-btn").addEventListener("click", function () {
      const id = document.getElementById("restock-existing-select").value;
      const found = inventory.find(function (x) { return x.id === id; });
      if (!found) return;
      const cost = costsMap[id] || {};
      restockDraft.push({
        itemId: found.id,
        name: found.name,
        section: found.section,
        category: found.category,
        unit: found.unit || "pcs",
        addedQty: 1,
        buyingPrice: Number(cost.buyingPrice) || 0,
        sellingPrice: Number(found.sellingPrice) || 0
      });
      renderRestockDraft();
    });

    document.getElementById("restock-add-new-btn").addEventListener("click", function () {
      restockDraft.push({
        itemId: "",
        name: "",
        section: activeStockSection,
        category: "General",
        unit: "pcs",
        addedQty: 1,
        buyingPrice: 0,
        sellingPrice: 0
      });
      renderRestockDraft();
    });

    document.getElementById("restock-csv-input").addEventListener("change", async function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const text = await file.text();
      const lines = text.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
      let added = 0;
      lines.forEach(function (line, i) {
        const cols = line.split(",").map(function (c) { return c.replace(/^"|"$/g, "").trim(); });
        if (i === 0 && /item/i.test(cols[0]) && /qty/i.test(cols[2] || "")) return;
        const name = cols[0];
        const qty = Number(cols[2]) || 0;
        if (!name || qty <= 0) return;
        const match = inventory.find(function (x) { return x.name.toLowerCase() === name.toLowerCase(); });
        restockDraft.push({
          itemId: match ? match.id : "",
          name: match ? match.name : name,
          section: match ? match.section : (cols[1] || "moto_hardware"),
          category: match ? match.category : "General",
          unit: cols[5] || (match ? match.unit : "pcs"),
          addedQty: qty,
          buyingPrice: Number(cols[3]) || (match && costsMap[match.id] ? costsMap[match.id].buyingPrice : 0) || 0,
          sellingPrice: Number(cols[4]) || (match ? match.sellingPrice : 0) || 0
        });
        added++;
      });
      e.target.value = "";
      renderRestockDraft();
      UI.showToast("Imported " + added + " rows from CSV.", "info");
    });

    document.getElementById("save-restock-btn").addEventListener("click", async function () {
      try {
        const saved = await SVC.adminRecordRestockOrder(activeBranchId, {
          date: document.getElementById("restock-date").value,
          supplier: document.getElementById("restock-supplier").value,
          receiptNo: document.getElementById("restock-receipt").value,
          items: restockDraft
        });
        document.getElementById("restock-modal").classList.add("hidden");
        UI.showToast("Restock order saved! Added +" + saved.totalUnitsAdded + " units to stock.", "success");
        await loadBranchData();
      } catch (err) {
        UI.showToast(err.message || "Failed to save restock order.", "error");
      }
    });
  }

  // Add Item Modal
  document.getElementById("open-add-item-btn").addEventListener("click", function () {
    const dtEl = document.getElementById("new-item-date");
    if (dtEl) dtEl.value = SVC.getTodayDateKey();
    document.getElementById("add-item-modal").classList.remove("hidden");
  });
  document.getElementById("close-add-item-btn").addEventListener("click", function () {
    document.getElementById("add-item-modal").classList.add("hidden");
  });
  document.getElementById("add-item-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    try {
      await SVC.adminSaveInventoryItem(
        activeBranchId,
        {
          section: document.getElementById("new-item-section").value,
          name: document.getElementById("new-item-name").value,
          category: document.getElementById("new-item-category").value,
          unit: document.getElementById("new-item-unit").value,
          dateAdded: (document.getElementById("new-item-date") && document.getElementById("new-item-date").value) || SVC.getTodayDateKey(),
          qty: Number(document.getElementById("new-item-qty").value) || 0,
          sellingPrice: Number(document.getElementById("new-item-sell").value) || 0,
          itemNo: inventory.length + 1
        },
        {
          buyingPrice: Number(document.getElementById("new-item-buy").value) || 0,
          supplier: "Owner Added"
        }
      );
      document.getElementById("add-item-modal").classList.add("hidden");
      document.getElementById("add-item-form").reset();
      UI.showToast("New stock item saved.", "success");
      await loadBranchData();
    } catch (err) {
      UI.showToast(err.message || "Failed to add stock item.", "error");
    }
  });

  // Add Branch Modal
  document.getElementById("open-add-branch-btn").addEventListener("click", function () {
    document.getElementById("add-branch-modal").classList.remove("hidden");
  });
  document.getElementById("close-add-branch-btn").addEventListener("click", function () {
    document.getElementById("add-branch-modal").classList.add("hidden");
  });
  document.getElementById("add-branch-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    try {
      const created = await SVC.registerBranch({
        branchId: document.getElementById("new-branch-id").value,
        branchName: document.getElementById("new-branch-name").value,
        managerName: document.getElementById("new-branch-mgr").value,
        managerPhone: document.getElementById("new-branch-phone").value
      });
      document.getElementById("add-branch-modal").classList.add("hidden");
      document.getElementById("add-branch-form").reset();
      activeBranchId = created.branchId;
      UI.showToast("Branch " + created.branchName + " registered!", "success");
      await loadBranchData();
    } catch (err) {
      UI.showToast(err.message || "Could not create branch.", "error");
    }
  });

  // Service Rates & Seed Inventory
  document.getElementById("save-rates-btn").addEventListener("click", async function () {
    try {
      await SVC.updateBranchRates(activeBranchId, {
        barbershopRateKes: Number(document.getElementById("rate-barbershop").value) || 0,
        phoneChargingRateKes: Number(document.getElementById("rate-charging").value) || 0
      });
      UI.showToast("Service rates updated.", "success");
    } catch (err) {
      UI.showToast(err.message || "Failed to update rates.", "error");
    }
  });

  document.getElementById("seed-inventory-btn").addEventListener("click", async function () {
    const ok = window.confirm(
      "Seed / reset " + (activeBranch.branchName || activeBranchId) +
      " inventory with the 90 workbook items (50 Moto & Hardware, 30 Mobile & Tech, 10 Lifestyle & Sundries)?"
    );
    if (!ok) return;
    try {
      const count = await SVC.adminSeedBranchInventory(activeBranchId);
      UI.showToast("Seeded " + count + " inventory items successfully!", "success");
      await loadBranchData();
    } catch (err) {
      UI.showToast(err.message || "Seed failed.", "error");
    }
  });

  // Password Management
  const ownerPassBtn = document.getElementById("update-owner-pass-btn");
  if (ownerPassBtn) {
    ownerPassBtn.addEventListener("click", async function () {
      const inp = document.getElementById("new-owner-pass");
      try {
        const res = await SVC.adminUpdatePassword("admin", inp.value);
        inp.value = "";
        UI.showToast(res.message, "success");
      } catch (err) {
        UI.showToast(err.message || "Could not update Owner password.", "error");
      }
    });
  }

  const mgrPassBtn = document.getElementById("update-mgr-pass-btn");
  if (mgrPassBtn) {
    mgrPassBtn.addEventListener("click", async function () {
      const inp = document.getElementById("new-mgr-pass");
      try {
        const res = await SVC.adminUpdatePassword("manager", inp.value);
        inp.value = "";
        UI.showToast(res.message, "success");
      } catch (err) {
        UI.showToast(err.message || "Could not update Manager password.", "error");
      }
    });
  }

  await loadBranchData();
})();
