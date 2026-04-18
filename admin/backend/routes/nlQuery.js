import express from "express";
import adminAuthMiddleware from "../middleware/adminAuth.js";
import { getNLQuerySuggestions, processNLQuery } from "../services/nlQueryService.js";

const router = express.Router();
router.use(adminAuthMiddleware);

router.post("/", async (req, res) => {
  try {
    const question = String(req.body?.question || "").trim();
    if (!question) {
      return res.status(400).json({ success: false, message: "question is required" });
    }
    const result = await processNLQuery(question, req.adminId || req.admin?.id || req.admin?._id);
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message || "Failed to process query" });
  }
});

router.get("/suggestions", async (_req, res) => {
  res.json({ success: true, suggestions: getNLQuerySuggestions() });
});

export default router;
