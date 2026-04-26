const ADMIN_PORTAL_BASE_URL =
  import.meta.env.VITE_ADMIN_PORTAL_URL || "http://localhost:8081/admin/login";

export const ADMIN_PORTAL_URL = ADMIN_PORTAL_BASE_URL.includes("from=")
  ? ADMIN_PORTAL_BASE_URL
  : `${ADMIN_PORTAL_BASE_URL}${
      ADMIN_PORTAL_BASE_URL.includes("?") ? "&" : "?"
    }from=main`;

export const MAIN_WEBSITE_URL =
  import.meta.env.VITE_MAIN_WEBSITE_URL || "http://localhost:8080/";
