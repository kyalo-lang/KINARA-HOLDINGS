/* ==========================================================================
   KNR Group — Unified Data & Firebase / Preview Service Layer
   Zero-Node.js compatible (works via file:// or any static web host)
   ========================================================================== */

(function (global) {
  "use strict";

  const CFG = global.KNR_CONFIG;
  const PREVIEW_PREFIX = "knr_preview_v1_";

  let fbApp = null;
  let fbAuth = null;
  let fbDb = null;

  function isLiveMode() {
    return CFG.isFirebaseConfigured() && typeof global.firebase !== "undefined";
  }

  function ensureFirebase() {
    if (!isLiveMode()) return false;
    if (!fbApp) {
      fbApp = global.firebase.apps.length
        ? global.firebase.app()
        : global.firebase.initializeApp(CFG.firebase);
      fbAuth = global.firebase.auth();
      fbDb = global.firebase.firestore();
    }
    return true;
  }

  // ---------- Utility Helpers ----------
  function roundQty(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function roundMoney(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function formatKes(n) {
    const val = Number(n) || 0;
    return "KES " + val.toLocaleString("en-KE", {
      minimumFractionDigits: val % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2
    });
  }

  function getTodayDateKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function getFaceAvatarUrl(url) {
    if (!url || typeof url !== "string") return "";
    if (url.includes("/image/upload/")) {
      return url.replace(
        "/image/upload/",
        "/image/upload/c_thumb,g_face,w_200,h_200,f_auto,q_auto/"
      );
    }
    return url;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function computeReportTotals(payload) {
    const retailItems = Array.isArray(payload.retailItems) ? payload.retailItems : [];
    let retailUnits = 0;
    let retailAmount = 0;
    retailItems.forEach(function (it) {
      const qty = Number(it.qty) || 0;
      const price = Number(it.sellingPrice) || 0;
      retailUnits += qty;
      retailAmount += qty * price;
    });

    const retailCash = Number(payload.retailCash) || 0;
    const retailMpesa = Number(payload.retailMpesa) || 0;

    const barber = payload.barbershop || {};
    const barberCount = Number(barber.count) || 0;
    const barberCash = Number(barber.cashAmount) || 0;
    const barberMpesa = Number(barber.mpesaAmount) || 0;
    const barberAmount = roundMoney(barberCash + barberMpesa);

    const charging = payload.phoneCharging || {};
    const chargingCount = Number(charging.count) || 0;
    const chargingCash = Number(charging.cashAmount) || 0;
    const chargingMpesa = Number(charging.mpesaAmount) || 0;
    const chargingAmount = roundMoney(chargingCash + chargingMpesa);

    const totalCash = roundMoney(retailCash + barberCash + chargingCash);
    const totalMpesa = roundMoney(retailMpesa + barberMpesa + chargingMpesa);
    const grandTotal = roundMoney(retailAmount + barberAmount + chargingAmount);

    return {
      retailLineCount: retailItems.length,
      retailUnits: roundQty(retailUnits),
      retailAmount: roundMoney(retailAmount),
      retailCash: roundMoney(retailCash),
      retailMpesa: roundMoney(retailMpesa),
      barbershopCount: barberCount,
      barbershopAmount: barberAmount,
      barbershopCash: roundMoney(barberCash),
      barbershopMpesa: roundMoney(barberMpesa),
      phoneChargingCount: chargingCount,
      phoneChargingAmount: chargingAmount,
      phoneChargingCash: roundMoney(chargingCash),
      phoneChargingMpesa: roundMoney(chargingMpesa),
      totalCash: totalCash,
      totalMpesa: totalMpesa,
      grandTotal: grandTotal
    };
  }

  // ---------- Preview Storage Helpers ----------
  function pGet(key, fallback) {
    try {
      const raw = global.localStorage.getItem(PREVIEW_PREFIX + key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function pSet(key, value) {
    global.localStorage.setItem(PREVIEW_PREFIX + key, JSON.stringify(value));
  }

  function ensurePreviewSeeded(branchId) {
    const bId = branchId || CFG.activeBranchId;
    const meta = CFG.getBranchMeta(bId);

    const branches = pGet("branches", {});
    if (!branches[bId]) {
      branches[bId] = {
        branchId: bId,
        branchName: meta.branchName,
        parentCompany: meta.parentCompany,
        managerName: meta.managerName,
        managerPhone: meta.managerPhone,
        killSwitch: false,
        defaultRates: Object.assign({}, meta.defaultRates),
        updatedAt: new Date().toISOString()
      };
      pSet("branches", branches);
    }

    const invKey = "inventory_" + bId;
    if (!pGet(invKey, null)) {
      const seed = Array.isArray(global.KNR_PUBLIC_CATALOG_SEED)
        ? global.KNR_PUBLIC_CATALOG_SEED
        : [];
      const cloned = seed.map(function (it) {
        return Object.assign({}, it, { branchId: bId });
      });
      pSet(invKey, cloned);
    }

    // Only Admin pages load KNR_ADMIN_COSTS_SEED, so store costs when available
    const costKey = "inventory_costs_" + bId;
    if (!pGet(costKey, null) && global.KNR_ADMIN_COSTS_SEED) {
      pSet(costKey, global.KNR_ADMIN_COSTS_SEED);
    }
  }

  // ---------- Authentication & Session ----------
  function getPreviewUser() {
    return pGet("session_user", null);
  }

  function getPreviewCredentials() {
    const meta = CFG.getBranchMeta(CFG.activeBranchId);
    const saved = pGet("credentials", null);
    if (saved) return saved;
    const defaults = {
      ownerEmail: meta.ownerEmail || "owner@kinaraholdings.com",
      ownerPassword: "KNR@Owner2026",
      managerEmail: meta.managerEmail || "knr1.manager@kinaraholdings.com",
      managerPassword: "KNR1@Manager2026"
    };
    pSet("credentials", defaults);
    return defaults;
  }

  async function login(email, password) {
    if (ensureFirebase()) {
      const cred = await fbAuth.signInWithEmailAndPassword(email.trim(), password);
      const userSnap = await fbDb.collection("users").doc(cred.user.uid).get();
      if (!userSnap.exists) {
        await fbAuth.signOut();
        throw new Error("Account profile missing in Firestore (users/" + cred.user.uid + "). Contact Admin.");
      }
      const profile = Object.assign({ uid: cred.user.uid, email: cred.user.email }, userSnap.data());
      if (profile.active === false) {
        await fbAuth.signOut();
        throw new Error("This account has been deactivated by the Owner Admin.");
      }
      return profile;
    }

    // Preview Mode login with real email + changeable password check
    const cleanEmail = (email || "").trim().toLowerCase();
    const pass = String(password || "");
    const creds = getPreviewCredentials();
    const savedUsers = pGet("users", {});
    let profile;

    if (cleanEmail === creds.ownerEmail.toLowerCase()) {
      if (pass !== creds.ownerPassword) {
        throw new Error("Incorrect Owner Admin password.");
      }
      profile = savedUsers["preview_admin"] || {
        uid: "preview_admin",
        email: creds.ownerEmail,
        role: "admin",
        name: "KINARA HOLDINGS Owner",
        phone: "",
        branchId: CFG.activeBranchId,
        photoUrl: "",
        active: true
      };
      savedUsers["preview_admin"] = profile;
    } else if (cleanEmail === creds.managerEmail.toLowerCase()) {
      if (pass !== creds.managerPassword) {
        throw new Error("Incorrect Manager password for KINARA HOLDINGS 1.");
      }
      const meta = CFG.getBranchMeta(CFG.activeBranchId);
      profile = savedUsers["preview_manager_knr_group_1"] || {
        uid: "preview_manager_knr_group_1",
        email: creds.managerEmail,
        role: "manager",
        name: "",
        phone: "",
        gender: "",
        workLocation: meta.branchName,
        branchId: CFG.activeBranchId,
        photoUrl: "",
        active: true
      };
      savedUsers["preview_manager_knr_group_1"] = profile;
    } else {
      throw new Error(
        "Unrecognized portal email. Use " + creds.managerEmail + " (Manager) or " + creds.ownerEmail + " (Owner)."
      );
    }

    pSet("users", savedUsers);
    pSet("session_user", profile);
    ensurePreviewSeeded(profile.branchId || CFG.activeBranchId);
    return profile;
  }

  async function adminUpdatePassword(targetRole, newPassword, targetEmail) {
    const cleanPass = String(newPassword || "").trim();
    if (cleanPass.length < 6) {
      throw new Error("Password must be at least 6 characters.");
    }

    if (ensureFirebase()) {
      if (targetRole === "admin") {
        const current = fbAuth.currentUser;
        if (!current) throw new Error("Not signed in.");
        await current.updatePassword(cleanPass);
        return { mode: "live", message: "Owner Admin password updated in Firebase Auth." };
      }
      // For another user (manager), Firebase client SDK sends a secure password reset email
      const emailToReset = targetEmail || CFG.getBranchMeta(CFG.activeBranchId).managerEmail;
      await fbAuth.sendPasswordResetEmail(emailToReset);
      return {
        mode: "live_reset_email",
        message: "Password reset link sent via Firebase Auth to " + emailToReset
      };
    }

    const creds = getPreviewCredentials();
    if (targetRole === "admin") {
      creds.ownerPassword = cleanPass;
    } else {
      creds.managerPassword = cleanPass;
    }
    pSet("credentials", creds);
    return {
      mode: "preview",
      message: (targetRole === "admin" ? "Owner Admin" : "KNR1 Manager") + " password updated."
    };
  }

  async function logout() {
    if (ensureFirebase()) {
      await fbAuth.signOut();
    }
    pSet("session_user", null);
  }

  function getCurrentUser() {
    return new Promise(function (resolve) {
      if (ensureFirebase()) {
        const unsub = fbAuth.onAuthStateChanged(async function (user) {
          unsub();
          if (!user) {
            resolve(null);
            return;
          }
          try {
            const snap = await fbDb.collection("users").doc(user.uid).get();
            if (!snap.exists) {
              resolve(null);
              return;
            }
            resolve(Object.assign({ uid: user.uid, email: user.email }, snap.data()));
          } catch (err) {
            console.error("Error fetching user profile:", err);
            resolve(null);
          }
        });
      } else {
        resolve(getPreviewUser());
      }
    });
  }

  // ---------- Branch Config & Kill-Switch ----------
  async function getBranch(branchId) {
    const bId = branchId || CFG.activeBranchId;
    const meta = CFG.getBranchMeta(bId);
    if (ensureFirebase()) {
      const snap = await fbDb.collection("branches").doc(bId).get();
      if (!snap.exists) {
        return {
          branchId: bId,
          branchName: meta.branchName,
          parentCompany: meta.parentCompany,
          managerName: meta.managerName,
          managerPhone: meta.managerPhone,
          killSwitch: false,
          defaultRates: Object.assign({}, meta.defaultRates)
        };
      }
      return Object.assign({ branchId: bId }, meta, snap.data());
    }
    ensurePreviewSeeded(bId);
    const branches = pGet("branches", {});
    return branches[bId] || meta;
  }

  async function getAllRegisteredBranches() {
    const registryKeys = Object.keys(CFG.branchesRegistry);
    if (ensureFirebase()) {
      const snap = await fbDb.collection("branches").get();
      const map = {};
      registryKeys.forEach(function (k) {
        map[k] = Object.assign({ killSwitch: false }, CFG.getBranchMeta(k));
      });
      snap.forEach(function (doc) {
        map[doc.id] = Object.assign({ branchId: doc.id }, CFG.getBranchMeta(doc.id), doc.data());
      });
      return Object.values(map);
    }
    ensurePreviewSeeded(CFG.activeBranchId);
    const branches = pGet("branches", {});
    const map = {};
    registryKeys.forEach(function (k) {
      map[k] = Object.assign({ killSwitch: false }, CFG.getBranchMeta(k));
    });
    Object.keys(branches).forEach(function (k) {
      map[k] = branches[k];
    });
    return Object.values(map);
  }

  async function setBranchKillSwitch(branchId, locked) {
    const bId = branchId || CFG.activeBranchId;
    if (ensureFirebase()) {
      await fbDb.collection("branches").doc(bId).set(
        {
          branchId: bId,
          killSwitch: Boolean(locked),
          updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      return;
    }
    ensurePreviewSeeded(bId);
    const branches = pGet("branches", {});
    branches[bId] = Object.assign({}, branches[bId], {
      killSwitch: Boolean(locked),
      updatedAt: new Date().toISOString()
    });
    pSet("branches", branches);
  }

  async function updateBranchRates(branchId, rates) {
    const bId = branchId || CFG.activeBranchId;
    const cleanRates = {
      barbershopRateKes: Number(rates.barbershopRateKes) || 0,
      phoneChargingRateKes: Number(rates.phoneChargingRateKes) || 0
    };
    if (ensureFirebase()) {
      await fbDb.collection("branches").doc(bId).set(
        {
          branchId: bId,
          defaultRates: cleanRates,
          updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      return cleanRates;
    }
    ensurePreviewSeeded(bId);
    const branches = pGet("branches", {});
    branches[bId] = Object.assign({}, branches[bId], {
      defaultRates: cleanRates,
      updatedAt: new Date().toISOString()
    });
    pSet("branches", branches);
    return cleanRates;
  }

  async function registerBranch(branchMeta) {
    const bId = String(branchMeta.branchId || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, "_");
    if (!bId) throw new Error("Branch ID is required.");
    const payload = {
      branchId: bId,
      branchName: String(branchMeta.branchName || bId).trim(),
      parentCompany: CFG.brandFullName,
      managerName: String(branchMeta.managerName || "Branch Manager").trim(),
      managerPhone: String(branchMeta.managerPhone || "").trim(),
      killSwitch: false,
      defaultRates: {
        barbershopRateKes: Number(branchMeta.barbershopRateKes) || 100,
        phoneChargingRateKes: Number(branchMeta.phoneChargingRateKes) || 20
      },
      updatedAt: new Date().toISOString()
    };
    if (ensureFirebase()) {
      await fbDb.collection("branches").doc(bId).set(
        Object.assign({}, payload, {
          updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
        }),
        { merge: true }
      );
      return payload;
    }
    const branches = pGet("branches", {});
    branches[bId] = payload;
    pSet("branches", branches);
    return payload;
  }

  // ---------- Inventory (Manager-Safe vs Admin-Only Costs) ----------
  async function getInventory(branchId) {
    const bId = branchId || CFG.activeBranchId;
    if (ensureFirebase()) {
      const snap = await fbDb
        .collection("branches")
        .doc(bId)
        .collection("inventory")
        .get();
      const items = [];
      snap.forEach(function (doc) {
        items.push(Object.assign({ id: doc.id }, doc.data()));
      });
      items.sort(function (a, b) {
        if (a.section !== b.section) return String(a.section).localeCompare(String(b.section));
        return (Number(a.itemNo) || 999) - (Number(b.itemNo) || 999);
      });
      return items;
    }
    ensurePreviewSeeded(bId);
    const items = pGet("inventory_" + bId, []);
    return items.slice().sort(function (a, b) {
      if (a.section !== b.section) return String(a.section).localeCompare(String(b.section));
      return (Number(a.itemNo) || 999) - (Number(b.itemNo) || 999);
    });
  }

  // ADMIN-ONLY: Reads buying prices / suppliers (Firestore rules block managers)
  async function getAdminInventoryCosts(branchId) {
    const bId = branchId || CFG.activeBranchId;
    if (ensureFirebase()) {
      const snap = await fbDb
        .collection("branches")
        .doc(bId)
        .collection("inventory_costs")
        .get();
      const map = {};
      snap.forEach(function (doc) {
        map[doc.id] = doc.data();
      });
      return map;
    }
    ensurePreviewSeeded(bId);
    return pGet("inventory_costs_" + bId, {});
  }

  async function adminSaveInventoryItem(branchId, item, costInfo) {
    const bId = branchId || CFG.activeBranchId;
    const itemId = item.id || ("custom_" + Date.now());
    const sectionMeta =
      CFG.stockSections.find(function (s) { return s.id === item.section; }) ||
      CFG.stockSections[0];

    const publicDoc = {
      id: itemId,
      itemNo: Number(item.itemNo) || 999,
      branchId: bId,
      section: sectionMeta.id,
      sectionLabel: sectionMeta.label,
      category: String(item.category || "General").trim(),
      name: String(item.name || "").trim(),
      unit: String(item.unit || "pcs").trim(),
      qty: roundQty(item.qty),
      sellingPrice: roundMoney(item.sellingPrice),
      dateAdded: String(item.dateAdded || getTodayDateKey()).trim(),
      lastRestockedDate: item.lastRestockedDate ? String(item.lastRestockedDate).trim() : "",
      active: item.active !== false
    };

    if (!publicDoc.name) throw new Error("Item name is required.");

    if (ensureFirebase()) {
      const batch = fbDb.batch();
      const invRef = fbDb.collection("branches").doc(bId).collection("inventory").doc(itemId);
      batch.set(
        invRef,
        Object.assign({}, publicDoc, {
          updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
        }),
        { merge: true }
      );
      if (costInfo) {
        const costRef = fbDb.collection("branches").doc(bId).collection("inventory_costs").doc(itemId);
        batch.set(
          costRef,
          {
            buyingPrice: roundMoney(costInfo.buyingPrice),
            totalCost: roundMoney((Number(costInfo.buyingPrice) || 0) * publicDoc.qty),
            supplier: String(costInfo.supplier || "").trim(),
            updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
          },
          { merge: true }
        );
      }
      await batch.commit();
      return publicDoc;
    }

    ensurePreviewSeeded(bId);
    const items = pGet("inventory_" + bId, []);
    const idx = items.findIndex(function (x) { return x.id === itemId; });
    if (idx >= 0) {
      items[idx] = Object.assign({}, items[idx], publicDoc);
    } else {
      items.push(publicDoc);
    }
    pSet("inventory_" + bId, items);

    if (costInfo) {
      const costs = pGet("inventory_costs_" + bId, {});
      costs[itemId] = {
        buyingPrice: roundMoney(costInfo.buyingPrice),
        totalCost: roundMoney((Number(costInfo.buyingPrice) || 0) * publicDoc.qty),
        supplier: String(costInfo.supplier || "").trim()
      };
      pSet("inventory_costs_" + bId, costs);
    }
    return publicDoc;
  }

  async function adminBatchUpdateInventory(branchId, updates) {
    const bId = branchId || CFG.activeBranchId;
    if (!Array.isArray(updates) || updates.length === 0) return 0;

    if (ensureFirebase()) {
      const batch = fbDb.batch();
      updates.forEach(function (u) {
        const ref = fbDb.collection("branches").doc(bId).collection("inventory").doc(u.id);
        batch.set(
          ref,
          {
            id: u.id,
            branchId: bId,
            qty: roundQty(u.qty),
            sellingPrice: roundMoney(u.sellingPrice),
            updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
          },
          { merge: true }
        );
      });
      await batch.commit();
      return updates.length;
    }

    ensurePreviewSeeded(bId);
    const items = pGet("inventory_" + bId, []);
    const map = {};
    updates.forEach(function (u) { map[u.id] = u; });
    items.forEach(function (it) {
      if (map[it.id]) {
        it.qty = roundQty(map[it.id].qty);
        it.sellingPrice = roundMoney(map[it.id].sellingPrice);
      }
    });
    pSet("inventory_" + bId, items);
    return updates.length;
  }

  async function listRestockOrders(branchId) {
    const bId = branchId || CFG.activeBranchId;
    if (ensureFirebase()) {
      const snap = await fbDb
        .collection("branches")
        .doc(bId)
        .collection("restock_orders")
        .orderBy("date", "desc")
        .get();
      const rows = [];
      snap.forEach(function (doc) {
        rows.push(Object.assign({ id: doc.id }, doc.data()));
      });
      return rows;
    }
    ensurePreviewSeeded(bId);
    const list = pGet("restock_orders_" + bId, []);
    return list.slice().sort(function (a, b) {
      return String(b.date || "").localeCompare(String(a.date || ""));
    });
  }

  async function adminRecordRestockOrder(branchId, order) {
    const bId = branchId || CFG.activeBranchId;
    const dateKey = order.date || getTodayDateKey();
    const supplier = String(order.supplier || "General Supplier").trim();
    const receiptNo = String(order.receiptNo || "").trim();
    const items = Array.isArray(order.items) ? order.items : [];
    const cleanItems = items
      .filter(function (it) { return Number(it.addedQty) > 0 && String(it.name || "").trim(); })
      .map(function (it) {
        const addedQty = roundQty(it.addedQty);
        const buyingPrice = roundMoney(it.buyingPrice);
        const sellingPrice = roundMoney(it.sellingPrice);
        return {
          itemId: it.itemId || ("custom_" + Date.now() + "_" + Math.floor(Math.random() * 1000)),
          isNew: !it.itemId,
          name: String(it.name).trim(),
          section: it.section || "moto_hardware",
          category: String(it.category || "General").trim(),
          unit: String(it.unit || "pcs").trim(),
          addedQty: addedQty,
          buyingPrice: buyingPrice,
          sellingPrice: sellingPrice,
          lineCost: roundMoney(addedQty * buyingPrice)
        };
      });

    if (!cleanItems.length) {
      throw new Error("Add at least one item with quantity > 0.");
    }

    let totalUnits = 0;
    let totalCost = 0;
    cleanItems.forEach(function (it) {
      totalUnits += it.addedQty;
      totalCost += it.lineCost;
    });

    const orderDoc = {
      id: "ord_" + Date.now(),
      branchId: bId,
      date: dateKey,
      supplier: supplier,
      receiptNo: receiptNo,
      items: cleanItems,
      itemCount: cleanItems.length,
      totalUnitsAdded: roundQty(totalUnits),
      totalOrderCost: roundMoney(totalCost),
      createdAtIso: new Date().toISOString()
    };

    if (ensureFirebase()) {
      const branchRef = fbDb.collection("branches").doc(bId);
      const batch = fbDb.batch();

      for (let i = 0; i < cleanItems.length; i++) {
        const line = cleanItems[i];
        const invRef = branchRef.collection("inventory").doc(line.itemId);
        const costRef = branchRef.collection("inventory_costs").doc(line.itemId);
        const sectionMeta =
          CFG.stockSections.find(function (s) { return s.id === line.section; }) ||
          CFG.stockSections[0];

        if (line.isNew) {
          batch.set(invRef, {
            id: line.itemId,
            itemNo: 999,
            branchId: bId,
            section: sectionMeta.id,
            sectionLabel: sectionMeta.label,
            category: line.category,
            name: line.name,
            unit: line.unit,
            qty: line.addedQty,
            sellingPrice: line.sellingPrice,
            dateAdded: dateKey,
            lastRestockedDate: dateKey,
            active: true,
            updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
          });
        } else {
          const snap = await invRef.get();
          const curQty = snap.exists ? (Number(snap.data().qty) || 0) : 0;
          const patch = {
            qty: roundQty(curQty + line.addedQty),
            lastRestockedDate: dateKey,
            updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
          };
          if (snap.exists && !snap.data().dateAdded) {
            patch.dateAdded = "Initial Stock";
          }
          if (line.sellingPrice > 0) patch.sellingPrice = line.sellingPrice;
          batch.set(invRef, patch, { merge: true });
        }

        if (line.buyingPrice > 0 || supplier) {
          batch.set(
            costRef,
            {
              buyingPrice: line.buyingPrice,
              totalCost: line.lineCost,
              supplier: supplier,
              updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
            },
            { merge: true }
          );
        }
      }

      const orderRef = branchRef.collection("restock_orders").doc(orderDoc.id);
      batch.set(
        orderRef,
        Object.assign({}, orderDoc, {
          createdAt: global.firebase.firestore.FieldValue.serverTimestamp()
        })
      );
      await batch.commit();
      return orderDoc;
    }

    // Preview Mode
    ensurePreviewSeeded(bId);
    const inv = pGet("inventory_" + bId, []);
    const costs = pGet("inventory_costs_" + bId, {});
    const invMap = {};
    inv.forEach(function (x) { invMap[x.id] = x; });

    cleanItems.forEach(function (line) {
      const sectionMeta =
        CFG.stockSections.find(function (s) { return s.id === line.section; }) ||
        CFG.stockSections[0];
      if (invMap[line.itemId]) {
        invMap[line.itemId].qty = roundQty((Number(invMap[line.itemId].qty) || 0) + line.addedQty);
        if (!invMap[line.itemId].dateAdded) {
          invMap[line.itemId].dateAdded = "Initial Stock";
        }
        invMap[line.itemId].lastRestockedDate = dateKey;
        if (line.sellingPrice > 0) {
          invMap[line.itemId].sellingPrice = line.sellingPrice;
        }
      } else {
        const created = {
          id: line.itemId,
          itemNo: inv.length + 1,
          branchId: bId,
          section: sectionMeta.id,
          sectionLabel: sectionMeta.label,
          category: line.category,
          name: line.name,
          unit: line.unit,
          qty: line.addedQty,
          sellingPrice: line.sellingPrice,
          dateAdded: dateKey,
          lastRestockedDate: dateKey,
          active: true
        };
        inv.push(created);
        invMap[line.itemId] = created;
      }

      if (line.buyingPrice > 0 || supplier) {
        costs[line.itemId] = {
          buyingPrice: line.buyingPrice,
          totalCost: line.lineCost,
          supplier: supplier
        };
      }
    });

    pSet("inventory_" + bId, inv);
    pSet("inventory_costs_" + bId, costs);

    const orders = pGet("restock_orders_" + bId, []);
    orders.unshift(orderDoc);
    pSet("restock_orders_" + bId, orders);
    return orderDoc;
  }

  async function adminSeedBranchInventory(branchId) {
    const bId = branchId || CFG.activeBranchId;
    const publicSeed = Array.isArray(global.KNR_PUBLIC_CATALOG_SEED)
      ? global.KNR_PUBLIC_CATALOG_SEED
      : [];
    const costsSeed = global.KNR_ADMIN_COSTS_SEED || {};
    const meta = CFG.getBranchMeta(bId);

    if (ensureFirebase()) {
      // Firestore batch limit is 500 ops; 87 * 2 + 1 = 175 ops -> fits in 1 batch
      const batch = fbDb.batch();
      const branchRef = fbDb.collection("branches").doc(bId);
      batch.set(
        branchRef,
        {
          branchId: bId,
          branchName: meta.branchName,
          parentCompany: meta.parentCompany,
          managerName: meta.managerName,
          managerPhone: meta.managerPhone,
          killSwitch: false,
          defaultRates: meta.defaultRates,
          seededAt: global.firebase.firestore.FieldValue.serverTimestamp()
        },
        { merge: true }
      );

      publicSeed.forEach(function (item) {
        const invRef = branchRef.collection("inventory").doc(item.id);
        batch.set(
          invRef,
          Object.assign({}, item, {
            branchId: bId,
            dateAdded: item.dateAdded || "Initial Stock",
            updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
          })
        );
        const cost = costsSeed[item.id];
        if (cost) {
          const costRef = branchRef.collection("inventory_costs").doc(item.id);
          batch.set(
            costRef,
            Object.assign({}, cost, {
              updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
            })
          );
        }
      });

      await batch.commit();
      return publicSeed.length;
    }

    const cloned = publicSeed.map(function (it) {
      return Object.assign({}, it, { branchId: bId, dateAdded: it.dateAdded || "Initial Stock" });
    });
    pSet("inventory_" + bId, cloned);
    pSet("inventory_costs_" + bId, Object.assign({}, costsSeed));
    return cloned.length;
  }

  // ---------- Daily Reports ----------
  async function getDailyReport(branchId, dateKey) {
    const bId = branchId || CFG.activeBranchId;
    if (ensureFirebase()) {
      const snap = await fbDb
        .collection("branches")
        .doc(bId)
        .collection("daily_reports")
        .doc(dateKey)
        .get();
      return snap.exists ? Object.assign({ id: snap.id }, snap.data()) : null;
    }
    ensurePreviewSeeded(bId);
    const reports = pGet("reports_" + bId, {});
    return reports[dateKey] || null;
  }

  async function listDailyReports(branchId) {
    const bId = branchId || CFG.activeBranchId;
    if (ensureFirebase()) {
      const snap = await fbDb
        .collection("branches")
        .doc(bId)
        .collection("daily_reports")
        .orderBy("date", "desc")
        .get();
      const rows = [];
      snap.forEach(function (doc) {
        rows.push(Object.assign({ id: doc.id }, doc.data()));
      });
      return rows;
    }
    ensurePreviewSeeded(bId);
    const reports = pGet("reports_" + bId, {});
    return Object.values(reports).sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date));
    });
  }

  async function submitDailyReport(branchId, user, payload) {
    const bId = branchId || CFG.activeBranchId;
    const dateKey = payload.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      throw new Error("Please select a valid date.");
    }

    const cleanRetail = (payload.retailItems || [])
      .filter(function (x) { return Number(x.qty) > 0; })
      .map(function (x) {
        return {
          itemId: x.itemId,
          name: x.name,
          section: x.section,
          sectionLabel: x.sectionLabel,
          unit: x.unit || "pcs",
          qty: roundQty(x.qty),
          sellingPrice: roundMoney(x.sellingPrice),
          lineTotal: roundMoney(Number(x.qty) * Number(x.sellingPrice))
        };
      });

    if (ensureFirebase()) {
      return await fbDb.runTransaction(async function (tx) {
        const branchRef = fbDb.collection("branches").doc(bId);
        const branchSnap = await tx.get(branchRef);
        if (branchSnap.exists && branchSnap.data().killSwitch === true) {
          throw new Error("Branch operations are currently paused by Owner Admin.");
        }

        const reportRef = branchRef.collection("daily_reports").doc(dateKey);
        const existingReport = await tx.get(reportRef);
        if (existingReport.exists) {
          throw new Error("A report for " + dateKey + " has already been submitted and locked.");
        }

        const invReads = [];
        for (let i = 0; i < cleanRetail.length; i++) {
          const rItem = cleanRetail[i];
          const invRef = branchRef.collection("inventory").doc(rItem.itemId);
          const invSnap = await tx.get(invRef);
          if (!invSnap.exists) {
            throw new Error("Stock item not found: " + rItem.name);
          }
          const invData = invSnap.data();
          const currentQty = Number(invData.qty) || 0;
          const authoritativePrice = Number(invData.sellingPrice) || 0;
          if (authoritativePrice <= 0) {
            throw new Error("Selling price is not yet set by Admin for: " + invData.name);
          }
          if (rItem.qty > currentQty) {
            throw new Error(
              "Insufficient stock for " + invData.name + " (Available: " + currentQty + ", Requested: " + rItem.qty + ")"
            );
          }
          rItem.sellingPrice = roundMoney(authoritativePrice);
          rItem.lineTotal = roundMoney(rItem.qty * authoritativePrice);
          invReads.push({ ref: invRef, newQty: roundQty(currentQty - rItem.qty) });
        }

        const normalizedPayload = Object.assign({}, payload, { retailItems: cleanRetail });
        const totals = computeReportTotals(normalizedPayload);
        if (
          totals.retailAmount > 0 &&
          Math.abs(totals.retailCash + totals.retailMpesa - totals.retailAmount) > 0.5
        ) {
          // Default to Cash if payment split wasn't adjusted
          normalizedPayload.retailCash = totals.retailAmount;
          normalizedPayload.retailMpesa = 0;
        }
        const finalTotals = computeReportTotals(normalizedPayload);

        invReads.forEach(function (entry) {
          tx.update(entry.ref, {
            qty: entry.newQty,
            updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
          });
        });

        const docData = {
          date: dateKey,
          branchId: bId,
          managerUid: user.uid,
          managerName: user.name || CFG.getBranchMeta(bId).managerName,
          managerPhone: user.phone || CFG.getBranchMeta(bId).managerPhone,
          status: "submitted_locked",
          retailItems: cleanRetail,
          retailCash: finalTotals.retailCash,
          retailMpesa: finalTotals.retailMpesa,
          barbershop: {
            count: Number(payload.barbershop && payload.barbershop.count) || 0,
            cashAmount: roundMoney(payload.barbershop && payload.barbershop.cashAmount),
            mpesaAmount: roundMoney(payload.barbershop && payload.barbershop.mpesaAmount)
          },
          phoneCharging: {
            count: Number(payload.phoneCharging && payload.phoneCharging.count) || 0,
            cashAmount: roundMoney(payload.phoneCharging && payload.phoneCharging.cashAmount),
            mpesaAmount: roundMoney(payload.phoneCharging && payload.phoneCharging.mpesaAmount)
          },
          notes: String(payload.notes || "").trim(),
          totals: finalTotals,
          submittedAt: global.firebase.firestore.FieldValue.serverTimestamp(),
          submittedAtIso: new Date().toISOString()
        };

        tx.set(reportRef, docData);
        return docData;
      });
    }

    // Preview Mode transaction simulation
    ensurePreviewSeeded(bId);
    const branch = await getBranch(bId);
    if (branch && branch.killSwitch) {
      throw new Error("Branch operations are currently paused by Owner Admin.");
    }
    const reports = pGet("reports_" + bId, {});
    if (reports[dateKey]) {
      throw new Error("A report for " + dateKey + " has already been submitted and locked.");
    }

    const inventory = pGet("inventory_" + bId, []);
    const invMap = {};
    inventory.forEach(function (it) { invMap[it.id] = it; });

    for (let i = 0; i < cleanRetail.length; i++) {
      const rItem = cleanRetail[i];
      const stockItem = invMap[rItem.itemId];
      if (!stockItem) throw new Error("Stock item not found: " + rItem.name);
      if ((Number(stockItem.sellingPrice) || 0) <= 0) {
        throw new Error("Selling price is not yet set by Admin for: " + stockItem.name);
      }
      if (rItem.qty > Number(stockItem.qty)) {
        throw new Error("Insufficient stock for " + stockItem.name);
      }
      rItem.sellingPrice = roundMoney(stockItem.sellingPrice);
      rItem.lineTotal = roundMoney(rItem.qty * stockItem.sellingPrice);
      stockItem.qty = roundQty(Number(stockItem.qty) - rItem.qty);
    }

    const normalizedPayload = Object.assign({}, payload, { retailItems: cleanRetail });
    const totals = computeReportTotals(normalizedPayload);
    if (
      totals.retailAmount > 0 &&
      Math.abs(totals.retailCash + totals.retailMpesa - totals.retailAmount) > 0.5
    ) {
      normalizedPayload.retailCash = totals.retailAmount;
      normalizedPayload.retailMpesa = 0;
    }
    const finalTotals = computeReportTotals(normalizedPayload);

    const docData = {
      id: dateKey,
      date: dateKey,
      branchId: bId,
      managerUid: user.uid,
      managerName: user.name || CFG.getBranchMeta(bId).managerName,
      managerPhone: user.phone || CFG.getBranchMeta(bId).managerPhone,
      status: "submitted_locked",
      retailItems: cleanRetail,
      retailCash: finalTotals.retailCash,
      retailMpesa: finalTotals.retailMpesa,
      barbershop: {
        count: Number(payload.barbershop && payload.barbershop.count) || 0,
        cashAmount: roundMoney(payload.barbershop && payload.barbershop.cashAmount),
        mpesaAmount: roundMoney(payload.barbershop && payload.barbershop.mpesaAmount)
      },
      phoneCharging: {
        count: Number(payload.phoneCharging && payload.phoneCharging.count) || 0,
        cashAmount: roundMoney(payload.phoneCharging && payload.phoneCharging.cashAmount),
        mpesaAmount: roundMoney(payload.phoneCharging && payload.phoneCharging.mpesaAmount)
      },
      notes: String(payload.notes || "").trim(),
      totals: finalTotals,
      submittedAtIso: new Date().toISOString()
    };

    pSet("inventory_" + bId, inventory);
    reports[dateKey] = docData;
    pSet("reports_" + bId, reports);
    return docData;
  }

  // ADMIN-ONLY: Edit/override a submitted & locked report and auto-adjust stock deltas
  async function adminOverrideReport(branchId, dateKey, updatedPayload, adminUser, reason) {
    const bId = branchId || CFG.activeBranchId;

    if (ensureFirebase()) {
      return await fbDb.runTransaction(async function (tx) {
        const branchRef = fbDb.collection("branches").doc(bId);
        const reportRef = branchRef.collection("daily_reports").doc(dateKey);
        const oldSnap = await tx.get(reportRef);
        if (!oldSnap.exists) {
          throw new Error("Report for " + dateKey + " not found.");
        }
        const oldData = oldSnap.data();

        const oldQtyMap = {};
        (oldData.retailItems || []).forEach(function (it) {
          oldQtyMap[it.itemId] = (oldQtyMap[it.itemId] || 0) + (Number(it.qty) || 0);
        });

        const newCleanRetail = (updatedPayload.retailItems || [])
          .filter(function (it) { return Number(it.qty) > 0; })
          .map(function (it) {
            return {
              itemId: it.itemId,
              name: it.name,
              section: it.section,
              sectionLabel: it.sectionLabel,
              unit: it.unit || "pcs",
              qty: roundQty(it.qty),
              sellingPrice: roundMoney(it.sellingPrice),
              lineTotal: roundMoney(Number(it.qty) * Number(it.sellingPrice))
            };
          });

        const newQtyMap = {};
        newCleanRetail.forEach(function (it) {
          newQtyMap[it.itemId] = (newQtyMap[it.itemId] || 0) + it.qty;
        });

        const allItemIds = Array.from(
          new Set(Object.keys(oldQtyMap).concat(Object.keys(newQtyMap)))
        );

        const invUpdates = [];
        for (let i = 0; i < allItemIds.length; i++) {
          const itemId = allItemIds[i];
          const deltaSold = roundQty((newQtyMap[itemId] || 0) - (oldQtyMap[itemId] || 0));
          if (deltaSold !== 0) {
            const invRef = branchRef.collection("inventory").doc(itemId);
            const invSnap = await tx.get(invRef);
            if (invSnap.exists) {
              const curStock = Number(invSnap.data().qty) || 0;
              const adjustedStock = roundQty(curStock - deltaSold);
              if (adjustedStock < 0) {
                throw new Error(
                  "Stock adjustment would go negative for " + invSnap.data().name +
                  " (Current: " + curStock + ", Extra sold: " + deltaSold + ")"
                );
              }
              invUpdates.push({ ref: invRef, newQty: adjustedStock });
            }
          }
        }

        const normalized = Object.assign({}, updatedPayload, { retailItems: newCleanRetail });
        const totals = computeReportTotals(normalized);

        invUpdates.forEach(function (u) {
          tx.update(u.ref, {
            qty: u.newQty,
            updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
          });
        });

        const overrideMeta = {
          overridden: true,
          overriddenByUid: adminUser.uid,
          overriddenByName: adminUser.name || "Owner Admin",
          overriddenAtIso: new Date().toISOString(),
          reason: String(reason || "Admin post-submission correction").trim(),
          previousGrandTotal: oldData.totals ? oldData.totals.grandTotal : 0
        };

        const patch = {
          retailItems: newCleanRetail,
          retailCash: totals.retailCash,
          retailMpesa: totals.retailMpesa,
          barbershop: {
            count: Number(updatedPayload.barbershop && updatedPayload.barbershop.count) || 0,
            cashAmount: roundMoney(updatedPayload.barbershop && updatedPayload.barbershop.cashAmount),
            mpesaAmount: roundMoney(updatedPayload.barbershop && updatedPayload.barbershop.mpesaAmount)
          },
          phoneCharging: {
            count: Number(updatedPayload.phoneCharging && updatedPayload.phoneCharging.count) || 0,
            cashAmount: roundMoney(updatedPayload.phoneCharging && updatedPayload.phoneCharging.cashAmount),
            mpesaAmount: roundMoney(updatedPayload.phoneCharging && updatedPayload.phoneCharging.mpesaAmount)
          },
          notes: String(updatedPayload.notes || "").trim(),
          totals: totals,
          status: "submitted_locked",
          adminOverride: overrideMeta,
          updatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
        };

        tx.update(reportRef, patch);
        return Object.assign({}, oldData, patch);
      });
    }

    // Preview Mode
    const reports = pGet("reports_" + bId, {});
    const oldData = reports[dateKey];
    if (!oldData) throw new Error("Report for " + dateKey + " not found.");

    const inventory = pGet("inventory_" + bId, []);
    const invMap = {};
    inventory.forEach(function (it) { invMap[it.id] = it; });

    const oldQtyMap = {};
    (oldData.retailItems || []).forEach(function (it) {
      oldQtyMap[it.itemId] = (oldQtyMap[it.itemId] || 0) + (Number(it.qty) || 0);
    });

    const newCleanRetail = (updatedPayload.retailItems || [])
      .filter(function (it) { return Number(it.qty) > 0; })
      .map(function (it) {
        return {
          itemId: it.itemId,
          name: it.name,
          section: it.section,
          sectionLabel: it.sectionLabel,
          unit: it.unit || "pcs",
          qty: roundQty(it.qty),
          sellingPrice: roundMoney(it.sellingPrice),
          lineTotal: roundMoney(Number(it.qty) * Number(it.sellingPrice))
        };
      });

    const newQtyMap = {};
    newCleanRetail.forEach(function (it) {
      newQtyMap[it.itemId] = (newQtyMap[it.itemId] || 0) + it.qty;
    });

    const allIds = Array.from(new Set(Object.keys(oldQtyMap).concat(Object.keys(newQtyMap))));
    allIds.forEach(function (itemId) {
      const deltaSold = roundQty((newQtyMap[itemId] || 0) - (oldQtyMap[itemId] || 0));
      if (deltaSold !== 0 && invMap[itemId]) {
        const nextQty = roundQty(Number(invMap[itemId].qty) - deltaSold);
        if (nextQty < 0) {
          throw new Error("Stock would become negative for " + invMap[itemId].name);
        }
        invMap[itemId].qty = nextQty;
      }
    });

    const normalized = Object.assign({}, updatedPayload, { retailItems: newCleanRetail });
    const totals = computeReportTotals(normalized);

    const updatedDoc = Object.assign({}, oldData, {
      retailItems: newCleanRetail,
      retailCash: totals.retailCash,
      retailMpesa: totals.retailMpesa,
      barbershop: {
        count: Number(updatedPayload.barbershop && updatedPayload.barbershop.count) || 0,
        cashAmount: roundMoney(updatedPayload.barbershop && updatedPayload.barbershop.cashAmount),
        mpesaAmount: roundMoney(updatedPayload.barbershop && updatedPayload.barbershop.mpesaAmount)
      },
      phoneCharging: {
        count: Number(updatedPayload.phoneCharging && updatedPayload.phoneCharging.count) || 0,
        cashAmount: roundMoney(updatedPayload.phoneCharging && updatedPayload.phoneCharging.cashAmount),
        mpesaAmount: roundMoney(updatedPayload.phoneCharging && updatedPayload.phoneCharging.mpesaAmount)
      },
      notes: String(updatedPayload.notes || "").trim(),
      totals: totals,
      status: "submitted_locked",
      adminOverride: {
        overridden: true,
        overriddenByUid: adminUser.uid,
        overriddenByName: adminUser.name || "Owner Admin",
        overriddenAtIso: new Date().toISOString(),
        reason: String(reason || "Admin post-submission correction").trim(),
        previousGrandTotal: oldData.totals ? oldData.totals.grandTotal : 0
      }
    });

    pSet("inventory_" + bId, inventory);
    reports[dateKey] = updatedDoc;
    pSet("reports_" + bId, reports);
    return updatedDoc;
  }

  async function updateManagerProfile(user, profilePatch) {
    const cleanPatch = {
      name: String(profilePatch.name || "").trim(),
      phone: String(profilePatch.phone || "").trim(),
      gender: String(profilePatch.gender || "").trim(),
      workLocation: String(profilePatch.workLocation || "").trim(),
      profileUpdatedAt: new Date().toISOString()
    };
    if (!cleanPatch.name) throw new Error("Please enter your full name.");
    if (!cleanPatch.phone) throw new Error("Please enter your phone number.");

    if (ensureFirebase()) {
      await fbDb.collection("users").doc(user.uid).update(
        Object.assign({}, cleanPatch, {
          profileUpdatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
        })
      );
    } else {
      const users = pGet("users", {});
      users[user.uid] = Object.assign({}, users[user.uid] || user, cleanPatch);
      pSet("users", users);
      const sess = getPreviewUser();
      if (sess && sess.uid === user.uid) {
        pSet("session_user", Object.assign({}, sess, cleanPatch));
      }
    }
    return Object.assign({}, user, cleanPatch);
  }

  // ---------- Cloudinary Direct Browser Upload ----------
  async function uploadManagerPhotoToCloudinary(user, branchId, file) {
    if (!file) throw new Error("Please select an image file first.");
    const bId = branchId || user.branchId || CFG.activeBranchId;

    let secureUrl = "";

    if (CFG.isCloudinaryConfigured()) {
      const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(CFG.cloudinary.cloudName)}/image/upload`;
      const formData = new FormData();
      formData.append("file", file);
      formData.append("upload_preset", CFG.cloudinary.uploadPreset);
      formData.append("folder", `${bId}/managers/${user.uid}`);

      const resp = await fetch(endpoint, { method: "POST", body: formData });
      const json = await resp.json();
      if (!resp.ok || !json.secure_url) {
        throw new Error((json.error && json.error.message) || "Cloudinary upload failed.");
      }
      secureUrl = json.secure_url;
    } else if (!isLiveMode()) {
      // Preview Mode fallback: read local image as Data URL when Cloudinary uploadPreset isn't set yet
      secureUrl = await new Promise(function (resolve, reject) {
        const reader = new FileReader();
        reader.onload = function () { resolve(reader.result); };
        reader.onerror = function () { reject(new Error("Could not read image file.")); };
        reader.readAsDataURL(file);
      });
    } else {
      throw new Error(
        "Cloudinary Unsigned Upload Preset is not configured in js/config.js (cloudinary.uploadPreset)."
      );
    }

    if (ensureFirebase()) {
      await fbDb.collection("users").doc(user.uid).update({
        photoUrl: secureUrl,
        photoUpdatedAt: global.firebase.firestore.FieldValue.serverTimestamp()
      });
    } else {
      const users = pGet("users", {});
      if (users[user.uid]) {
        users[user.uid].photoUrl = secureUrl;
        pSet("users", users);
      }
      const sess = getPreviewUser();
      if (sess && sess.uid === user.uid) {
        sess.photoUrl = secureUrl;
        pSet("session_user", sess);
      }
    }

    return secureUrl;
  }

  global.KNR_SERVICE = {
    isLiveMode: isLiveMode,
    roundQty: roundQty,
    roundMoney: roundMoney,
    formatKes: formatKes,
    getTodayDateKey: getTodayDateKey,
    getFaceAvatarUrl: getFaceAvatarUrl,
    escapeHtml: escapeHtml,
    computeReportTotals: computeReportTotals,
    login: login,
    adminUpdatePassword: adminUpdatePassword,
    logout: logout,
    getCurrentUser: getCurrentUser,
    getBranch: getBranch,
    getAllRegisteredBranches: getAllRegisteredBranches,
    setBranchKillSwitch: setBranchKillSwitch,
    updateBranchRates: updateBranchRates,
    registerBranch: registerBranch,
    getInventory: getInventory,
    getAdminInventoryCosts: getAdminInventoryCosts,
    adminSaveInventoryItem: adminSaveInventoryItem,
    adminBatchUpdateInventory: adminBatchUpdateInventory,
    listRestockOrders: listRestockOrders,
    adminRecordRestockOrder: adminRecordRestockOrder,
    adminSeedBranchInventory: adminSeedBranchInventory,
    getDailyReport: getDailyReport,
    listDailyReports: listDailyReports,
    submitDailyReport: submitDailyReport,
    adminOverrideReport: adminOverrideReport,
    updateManagerProfile: updateManagerProfile,
    uploadManagerPhotoToCloudinary: uploadManagerPhotoToCloudinary
  };
})(window);
