// Shared by the seed script (plain Node) and the specs: no imports with side effects.
export const VIEWPORTS = ["w320", "w360", "w390", "w430", "w768", "w1280"] as const;
export const E2E_PORT = 3100;
export const E2E_ORIGIN = `http://localhost:${E2E_PORT}`;

// Session tokens that exist only in the wiped-and-seeded test database.
export const ADMIN_TOKEN = "e2e-admin-session-token";
export const CUSTOMER_TOKEN = "e2e-customer-session-token";
