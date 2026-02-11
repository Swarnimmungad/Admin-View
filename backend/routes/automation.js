import { Router } from "express";
import employee from "../middleware/auth.js";

const router = Router();
const { employeeAuth } = employee;

router.get("/status", employeeAuth, async (req, res) => {
  const enabled =
    (process.env.ENABLE_INNGEST_AUTOMATION || "true").toLowerCase() ===
    "true";
  res.json({
    success: true,
    automation: {
      enabled,
      provider: "inngest-compatible",
    },
  });
});

export default router;
