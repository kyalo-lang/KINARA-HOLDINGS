/* ==========================================================================
   KNR Group — Shared Auth Guard, Shell Navigation & Toast Helpers
   ========================================================================== */

(function (global) {
  "use strict";

  const CFG = global.KNR_CONFIG;
  const SVC = global.KNR_SERVICE;

  function showToast(message, type) {
    let container = document.getElementById("knr-toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "knr-toast-container";
      container.className = "toast-container";
      document.body.appendChild(container);
    }
    const toast = document.createElement("div");
    toast.className = "toast toast-" + (type || "info");
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(function () {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.25s ease";
      setTimeout(function () { toast.remove(); }, 260);
    }, 3600);
  }

  function renderHeader(options) {
    const header = document.getElementById("knr-top-header");
    if (!header) return;

    const branchMeta = CFG.getBranchMeta(options.branchId || CFG.activeBranchId);
    const activePage = options.activePage || "";
    const isAdmin = options.role === "admin";

    const isAdminSubdir = global.location.pathname.includes("/admin");
    const prefix = isAdminSubdir ? "../" : "";

    const navHtml = isAdmin
      ? `<a href="${prefix}admin/" class="nav-link ${activePage === "admin" ? "active" : ""}">Owner Dashboard</a>`
      : `
        <a href="manager.html" class="nav-link ${activePage === "manager" ? "active" : ""}">Manager</a>
        <a href="stock.html" class="nav-link ${activePage === "stock" ? "active" : ""}">Stock</a>
        <a href="daily-report.html" class="nav-link ${activePage === "daily-report" ? "active" : ""}">Daily Report</a>
      `;

    const modeBadge = SVC.isLiveMode()
      ? `<span class="badge badge-emerald">Live Sync</span>`
      : `<span class="badge badge-warning">Preview Mode</span>`;

    header.innerHTML = `
      <div class="top-header-inner">
        <a href="${isAdmin ? (prefix + "admin/") : "manager.html"}" class="brand-lockup">
          <img src="${SVC.escapeHtml(CFG.logoUrl)}" alt="KNR Group Logo" class="brand-logo" />
          <div class="brand-text">
            <span class="brand-title">${SVC.escapeHtml(CFG.brandName)}</span>
            <span class="brand-sub">${isAdmin ? "Owner Admin" : SVC.escapeHtml(branchMeta.branchName)}</span>
          </div>
        </a>
        <nav class="desktop-nav" aria-label="Primary Navigation">
          ${navHtml}
        </nav>
        <div class="header-actions">
          ${modeBadge}
          <button type="button" id="knr-logout-btn" class="btn btn-secondary btn-sm">Sign Out</button>
        </div>
      </div>
    `;

    const logoutBtn = document.getElementById("knr-logout-btn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", async function () {
        await SVC.logout();
        global.location.href = isAdmin ? (prefix + "admin/") : (prefix + "index.html");
      });
    }
  }

  function renderMobileBottomNav(activePage) {
    const nav = document.getElementById("knr-bottom-nav");
    if (!nav) return;
    nav.innerHTML = `
      <a href="manager.html" class="bottom-nav-item ${activePage === "manager" ? "active" : ""}">
        <svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
        <span>Manager</span>
      </a>
      <a href="stock.html" class="bottom-nav-item ${activePage === "stock" ? "active" : ""}">
        <svg viewBox="0 0 24 24"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
        <span>Stock</span>
      </a>
      <a href="daily-report.html" class="bottom-nav-item ${activePage === "daily-report" ? "active" : ""}">
        <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M9 16l2 2 4-4"/></svg>
        <span>Daily Ops</span>
      </a>
    `;
  }

  async function requireAuth(options) {
    const requiredRole = options.requiredRole; // "manager" or "admin"
    const isAdminSubdir = global.location.pathname.includes("/admin");
    const prefix = isAdminSubdir ? "../" : "";
    const user = await SVC.getCurrentUser();
    if (!user) {
      if (requiredRole === "admin") {
        return null; // admin/index.html renders its own private Owner Login Gate
      }
      global.location.href = prefix + "index.html";
      return null;
    }
    if (requiredRole === "admin" && user.role !== "admin") {
      global.location.href = prefix + "manager.html";
      return null;
    }
    if (requiredRole === "manager") {
      if (user.role === "admin") {
        global.location.href = "admin/";
        return null;
      }
      if (user.branchId && user.branchId !== CFG.activeBranchId) {
        showToast("Access restricted to " + CFG.getBranchMeta(CFG.activeBranchId).branchName, "error");
        await SVC.logout();
        global.location.href = "index.html";
        return null;
      }
    }

    renderHeader({
      role: user.role,
      branchId: user.branchId || CFG.activeBranchId,
      activePage: options.activePage
    });

    if (user.role === "manager") {
      renderMobileBottomNav(options.activePage);
      const branch = await SVC.getBranch(CFG.activeBranchId);
      if (branch && branch.killSwitch === true) {
        renderKillSwitchLockout(branch);
        return { user: user, branch: branch, lockedByKillSwitch: true };
      }
      checkAndRender11PmNotice(CFG.activeBranchId);
      return { user: user, branch: branch, lockedByKillSwitch: false };
    }

    return { user: user, branch: await SVC.getBranch(CFG.activeBranchId), lockedByKillSwitch: false };
  }

  async function checkAndRender11PmNotice(branchId) {
    const main = document.getElementById("knr-main");
    if (!main) return;

    const meta = CFG.getBranchMeta(branchId);
    const cutoffHour = Number(meta.dailySubmissionHour) || 23; // 11:00 PM

    async function evaluate() {
      const now = new Date();
      const hour = now.getHours();
      const todayKey = SVC.getTodayDateKey();
      const existingBanner = document.getElementById("knr-11pm-notice");

      if (hour < cutoffHour) {
        if (existingBanner) existingBanner.remove();
        return;
      }

      const todayReport = await SVC.getDailyReport(branchId, todayKey);
      if (todayReport) {
        if (existingBanner) existingBanner.remove();
        return;
      }

      if (!existingBanner) {
        const banner = document.createElement("div");
        banner.id = "knr-11pm-notice";
        banner.className = "reminder-11pm";
        banner.innerHTML = `
          <div>
            <strong>11:00 PM Daily Submission Notice</strong>
            <div class="text-xs mt-1">
              Today's revenues for <strong>${SVC.escapeHtml(meta.branchName)}</strong> (${SVC.escapeHtml(todayKey)}) have not been submitted &amp; locked yet.
            </div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <a href="daily-report.html" class="btn btn-gold btn-sm">Submit Today's Report</a>
          </div>
        `;
        main.insertBefore(banner, main.firstChild);

        if ("Notification" in global && global.Notification.permission === "granted") {
          try {
            new global.Notification("KINARA HOLDINGS 1 — 11:00 PM Notice", {
              body: "Please submit and lock today's daily revenue report (" + todayKey + ").",
              icon: CFG.logoUrl
            });
          } catch (e) { /* ignore */ }
        }
      }
    }

    await evaluate();
    setInterval(evaluate, 60000);
  }

  function renderKillSwitchLockout(branch) {
    const main = document.getElementById("knr-main");
    if (!main) return;
    main.innerHTML = `
      <div class="card card-gold mt-6" style="max-width:520px;margin:32px auto;text-align:center;padding:28px 20px;">
        <img src="${SVC.escapeHtml(CFG.logoUrl)}" alt="KNR Group" style="width:64px;height:64px;margin:0 auto 14px;border-radius:12px;" />
        <span class="badge badge-danger">Branch Access Paused</span>
        <h1 class="text-xl font-bold mt-3">${SVC.escapeHtml(branch.branchName || "KNR Group 1")} Temporarily Locked</h1>
        <p class="text-sm text-muted mt-2">
          Operations for this hub have been paused by the Owner Admin via the Master Kill-Switch.
          Please contact the Owner Admin to restore access.
        </p>
      </div>
    `;
  }

  global.KNR_UI = {
    showToast: showToast,
    renderHeader: renderHeader,
    renderMobileBottomNav: renderMobileBottomNav,
    requireAuth: requireAuth
  };
})(window);
