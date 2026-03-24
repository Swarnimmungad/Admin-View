import express from "express";
import Session from "../models/Session.js";

const router = express.Router();

router.post("/lock", async (req, res) => {
  const { employeeId, reason } = req.body;

  const session = await Session.findOne({
    employeeId,
    status: "active",
  });

  if (!session) {
    return res.status(404).json({ message: "Active session not found" });
  }

  session.status = "locked";
  session.lockReason = reason;
  await session.save();

  res.json({ success: true });
});

router.post("/unlock", async (req, res) => {
  const { employeeId } = req.body;

  const session = await Session.findOne({
    employeeId,
    status: "locked",
  });

  if (!session) {
    return res.status(404).json({ message: "Locked session not found" });
  }

  session.status = "active";
  session.lockReason = "";
  await session.save();

  res.json({ success: true });
});

router.post("/terminate", async (req, res) => {
  const { employeeId, reason } = req.body;

  const session = await Session.findOne({ employeeId });
  if (!session) {
    return res.status(404).json({ message: "Session not found" });
  }

  session.status = "terminated";
  session.lockReason = reason;
  await session.save();

  res.json({ success: true });
});

export default router;
