const fs = require("fs");

const requiredTailwindDirectives = [
  "@tailwind base;",
  "@tailwind components;",
  "@tailwind utilities;",
];

const checks = [
  {
    path: "frontend/app/globals.css",
    kind: "tailwind",
  },
  {
    path: "admin/frontend/app/globals.css",
    kind: "tailwind",
  },
  {
    path: "frontend/src/styles/theme.css",
    kind: "nonempty",
  },
];

let hasError = false;

for (const check of checks) {
  if (!fs.existsSync(check.path)) {
    console.error(`[style-guard] Missing file: ${check.path}`);
    hasError = true;
    continue;
  }

  const content = fs.readFileSync(check.path, "utf8");
  if (check.kind === "tailwind") {
    for (const directive of requiredTailwindDirectives) {
      if (!content.includes(directive)) {
        console.error(
          `[style-guard] Missing directive "${directive}" in ${check.path}`
        );
        hasError = true;
      }
    }
  }

  if (check.kind === "nonempty" && content.trim().length === 0) {
    console.error(`[style-guard] File is empty: ${check.path}`);
    hasError = true;
  }
}

if (hasError) {
  process.exit(1);
}

console.log("[style-guard] OK");
