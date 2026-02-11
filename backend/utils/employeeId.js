export const EMPLOYEE_ID_REGEX = /^EMP-\d{4}-\d{6}$/;

export const generateEmployeeId = (year = new Date().getUTCFullYear()) => {
  const value = Math.floor(1 + Math.random() * 999999);
  return `EMP-${year}-${String(value).padStart(6, "0")}`;
};

export const createUniqueEmployeeId = async (
  existsFn,
  maxAttempts = 20,
  year = new Date().getUTCFullYear()
) => {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = generateEmployeeId(year);
    const exists = await existsFn(candidate);
    if (!exists) {
      return candidate;
    }
  }

  throw new Error("EMPLOYEE_ID_GENERATION_FAILED");
};
