/* ==========================================================================
   KNR Group (Kinara Group) — Branch Template Configuration
   ==========================================================================
   TO CLONE THIS TEMPLATE FOR KNR GROUP 2, KNR GROUP 3, ETC.:
   1. Duplicate this project folder (or deploy to a new branch path).
   2. Change `activeBranchId` below to "knr_group_2" (or "knr_group_3").
   3. Add the branch metadata entry in `branchesRegistry` below.
   4. Reuse the same Firebase project (multi-branch isolated by branchId!)
      or point `firebase` to a dedicated project if preferred.
   ========================================================================== */

(function (global) {
  "use strict";

  const KNR_LOGO_URL =
    "https://res.cloudinary.com/duuqawuka/image/upload/f_auto/q_auto/KNR_Group_Corporate_Logo_z2qjpb.png";

  const STOCK_SECTIONS = [
    {
      id: "moto_hardware",
      label: "Moto & Hardware Stock",
      workbookSheet: "Spare Parts",
      shortLabel: "Moto & Hardware"
    },
    {
      id: "mobile_tech",
      label: "Mobile & Tech Stock",
      workbookSheet: "Phone Accessories",
      shortLabel: "Mobile & Tech"
    },
    {
      id: "lifestyle_sundries",
      label: "Lifestyle & Sundries Stock",
      workbookSheet: "Others",
      shortLabel: "Lifestyle & Sundries"
    }
  ];

  // Branch registry template: add KNR Group 2, KNR Group 3 here as you expand.
  const BRANCHES_REGISTRY = {
    knr_group_1: {
      branchId: "knr_group_1",
      branchName: "KINARA HOLDINGS 1",
      parentCompany: "KINARA HOLDINGS (KNR Group)",
      managerName: "",
      managerPhone: "",
      managerEmail: "knr1.manager@kinaraholdings.com",
      ownerEmail: "owner@kinaraholdings.com",
      dailySubmissionHour: 23,
      cloudinaryFolder: "knr_group_1/managers",
      defaultRates: {
        barbershopRateKes: 100,
        phoneChargingRateKes: 20
      }
    }
    // Example for future expansion:
    // knr_group_2: {
    //   branchId: "knr_group_2",
    //   branchName: "KNR Group 2",
    //   parentCompany: "KNR Group (Kinara Group)",
    //   managerName: "Branch 2 Manager",
    //   managerPhone: "+254700000000",
    //   cloudinaryFolder: "knr_group_2/managers",
    //   defaultRates: { barbershopRateKes: 100, phoneChargingRateKes: 20 }
    // }
  };

  global.KNR_CONFIG = {
    // Active branch lock for the Manager portal (KNR Group 1)
    activeBranchId: "knr_group_1",
    brandName: "KNR Group",
    brandFullName: "KNR Group (Kinara Group)",
    currency: "KES",
    logoUrl: KNR_LOGO_URL,
    stockSections: STOCK_SECTIONS,
    branchesRegistry: BRANCHES_REGISTRY,

    // ----------------------------------------------------------------------
    // 1) FIREBASE CONFIGURATION (Replace placeholders with your Firebase web app config)
    // ----------------------------------------------------------------------
    firebase: {
      apiKey: "YOUR_FIREBASE_API_KEY",
      authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
      projectId: "YOUR_PROJECT_ID",
      storageBucket: "YOUR_PROJECT_ID.appspot.com",
      messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
      appId: "YOUR_FIREBASE_APP_ID"
    },

    // ----------------------------------------------------------------------
    // 2) CLOUDINARY CONFIGURATION (Unsigned direct browser upload)
    // ----------------------------------------------------------------------
    cloudinary: {
      cloudName: "duuqawuka",
      uploadPreset: "YOUR_UNSIGNED_UPLOAD_PRESET"
    },

    // ----------------------------------------------------------------------
    // Helper: Is Firebase configured?
    // ----------------------------------------------------------------------
    isFirebaseConfigured: function () {
      const fb = this.firebase || {};
      return (
        Boolean(fb.apiKey) &&
        fb.apiKey !== "YOUR_FIREBASE_API_KEY" &&
        Boolean(fb.projectId) &&
        fb.projectId !== "YOUR_PROJECT_ID"
      );
    },

    isCloudinaryConfigured: function () {
      const cld = this.cloudinary || {};
      return (
        Boolean(cld.cloudName) &&
        Boolean(cld.uploadPreset) &&
        cld.uploadPreset !== "YOUR_UNSIGNED_UPLOAD_PRESET"
      );
    },

    getBranchMeta: function (branchId) {
      const id = branchId || this.activeBranchId;
      return (
        this.branchesRegistry[id] || {
          branchId: id,
          branchName: id.replace(/_/g, " ").toUpperCase(),
          parentCompany: this.brandFullName,
          managerName: "Branch Manager",
          managerPhone: "",
          cloudinaryFolder: id + "/managers",
          defaultRates: { barbershopRateKes: 100, phoneChargingRateKes: 20 }
        }
      );
    }
  };
})(window);
