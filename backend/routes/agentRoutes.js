import express from "express";
import { secureLogin } from "../services/agentAuthService.js";

const router = express.Router();

router.post("/secure-login", secureLogin);

export default router;
