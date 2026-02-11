export function filterEmployeesForCards(employees, searchQuery) {
  if (!Array.isArray(employees)) return [];
  const needle = String(searchQuery || "")
    .trim()
    .toLowerCase();

  if (!needle) return employees;

  return employees.filter((employee) => {
    const employeeId = String(employee?.employeeId || "").toLowerCase();
    const name = String(employee?.name || "").toLowerCase();
    return employeeId.includes(needle) || name.includes(needle);
  });
}
