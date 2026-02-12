export const MAIN_WEBSITE_URL =
  import.meta.env.VITE_MAIN_WEBSITE_URL ||
  (typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_MAIN_WEBSITE_URL : undefined) ||
  "http://localhost:8080/";


