export const generateEmployeeId = () => {
  const value = Math.floor(10000 + Math.random() * 90000);
  return `EMP-${value}`;
};

export const createUniqueEmployeeId = async (
  existsFn,
  maxAttempts = 20
) => {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = generateEmployeeId();
    const exists = await existsFn(candidate);
    if (!exists) {
      return candidate;
    }
  }

  throw new Error("EMPLOYEE_ID_GENERATION_FAILED");
};

