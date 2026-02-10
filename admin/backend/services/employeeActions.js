import axios from "axios";

const EMPLOYEE_BACKEND_URL = "http://localhost:5000"; // adjust port

export const lockEmployee = async (req, res) => {
  const { employeeId, reason } = req.body;

  await axios.post(
    `${EMPLOYEE_BACKEND_URL}/api/internal/session/lock`,
    { employeeId, reason }
  );

  // You already log actions here
  res.json({ success: true });
};

export const terminateEmployee = async (req, res) => {
  const { employeeId, reason } = req.body;

  await axios.post(
    `${EMPLOYEE_BACKEND_URL}/api/internal/session/terminate`,
    { employeeId, reason }
  );

  res.json({ success: true });
};
