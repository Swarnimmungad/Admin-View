import express from "express";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { getForecastDashboard, getForecastForEmployee } from "../services/forecastService.js";

const router = express.Router();
router.use(adminAuthMiddleware);

router.get("/dashboard", async (req, res) => {
  try {
    const forecasts = await getForecastDashboard(false);
    res.json({ success: true, forecasts, generatedAt: new Date().toISOString() });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to load forecast dashboard", error: error.message });
  }
});

router.get("/employee/:employeeId", async (req, res) => {
  try {
    const forecast = await getForecastForEmployee(req.params.employeeId);
    if (!forecast) {
      return res.status(404).json({ success: false, message: "Employee forecast not found" });
    }
    res.json({ success: true, forecast });
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to load employee forecast", error: error.message });
  }
});

export default router;
