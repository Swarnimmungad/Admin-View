import AccessRequest from "../models/AccessRequest.js";
import { AccessRequestService } from "../services/AccessRequestService.js";

export async function runExpiredAccessCleanup() {
  await AccessRequestService.revokeExpiredAccess();
  await AccessRequest.updateMany(
    { status: "pending", expiresAt: { $lt: new Date() } },
    { $set: { status: "expired" } },
  );
}
