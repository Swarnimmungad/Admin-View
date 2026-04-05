import express from "express";
import adminAuthMiddleware from "../middleware/adminAuth.js";

const router = express.Router();

router.get("/api/system/health", adminAuthMiddleware, async (req, res) => {
  const services = {};

  try {
    const mlRes = await fetch(
      `${process.env.ML_SERVICE_URL || "http://localhost:8000"}/health`,
      { signal: AbortSignal.timeout(2000) },
    );
    const mlData = await mlRes.json().catch(() => ({}));
    services.ml = { online: mlRes.ok, ...mlData };
  } catch {
    services.ml = { online: false, status: "offline" };
  }

  try {
    const empRes = await fetch(
      `${process.env.EMPLOYEE_BACKEND_URL || "http://localhost:5000"}/health`,
      { signal: AbortSignal.timeout(2000) },
    );
    services.employeeBackend = { online: empRes.ok };
  } catch {
    services.employeeBackend = { online: false };
  }

  services.adminBackend = { online: true };

  try {
    const inngestRes = await fetch("http://localhost:8288", {
      signal: AbortSignal.timeout(2000),
    });
    services.inngest = {
      online: inngestRes.ok || inngestRes.status < 500,
    };
  } catch {
    services.inngest = { online: false };
  }

  res.json({ success: true, services });
});

export default router;
