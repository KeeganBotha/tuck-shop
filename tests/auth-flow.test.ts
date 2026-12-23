import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { auth } from "@/lib/server/auth";
import { config } from "@/lib/server/config";
import { createCustomer, db, freshDatabase } from "./helpers/db";

// Phase 5: the sign-in round trip through the REAL Better Auth handler and
// real Postgres. Only Google itself is simulated: its token endpoint is
// answered locally with an id token for whichever person the test says is
// signing in. Everything after that (state check, the three access gates,
// user/account/session rows, cookies, redirects) is the production path.
// The round trip against Google's real servers is the owner's manual check.

const BASE = config.BETTER_AUTH_URL;
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

type GooglePerson = { sub: string; email: string; name: string; emailVerified?: boolean };
let signingIn: GooglePerson;

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function idTokenFor(person: GooglePerson): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: "https://accounts.google.com",
    aud: config.GOOGLE_CLIENT_ID,
    sub: person.sub,
    email: person.email,
    email_verified: person.emailVerified ?? true,
    name: person.name,
    iat: now,
    exp: now + 3600,
  };
  return `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.c2lnbmF0dXJl`;
}

const realFetch = globalThis.fetch;

beforeAll(() => {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith(TOKEN_ENDPOINT)) {
      return Response.json({
        access_token: "test-access-token",
        token_type: "Bearer",
        expires_in: 3600,
        scope: "openid email profile",
        id_token: idTokenFor(signingIn),
      });
    }
    return realFetch(input, init);
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(async () => {
  await freshDatabase();
});

/** `name=value` pairs from a response's Set-Cookie headers, as a Cookie header. */
function cookiesOf(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

/** Click "Continue with Google", then come back from Google as `person`. */
async function signInAs(person: GooglePerson) {
  signingIn = person;
  const start = await auth.handler(
    new Request(`${BASE}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: JSON.stringify({ provider: "google", callbackURL: "/", errorCallbackURL: "/sign-in" }),
    }),
  );
  expect(start.status).toBe(200);
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  expect(new URL(url).origin).toBe("https://accounts.google.com");
  expect(state).toBeTruthy();

  const callback = await auth.handler(
    new Request(`${BASE}/api/auth/callback/google?code=test-code&state=${encodeURIComponent(state!)}`, {
      headers: { cookie: cookiesOf(start) },
    }),
  );
  expect(callback.status).toBe(302);
  const location = new URL(callback.headers.get("location")!, BASE);
  const session = await auth.api.getSession({ headers: new Headers({ cookie: cookiesOf(callback) }) });
  return { location, session, cookie: cookiesOf(callback) };
}

const owner: GooglePerson = { sub: "google-owner", email: config.OWNER_EMAIL, name: "Keegan" };

describe("Google sign-in round trip", () => {
  it("signs the owner in as ADMIN with their own customer account", async () => {
    const { location, session } = await signInAs(owner);

    expect(location.pathname).toBe("/");
    expect(location.searchParams.get("error")).toBeNull();
    expect(session?.user).toMatchObject({ email: config.OWNER_EMAIL, role: "ADMIN" });

    const account = await db.customerAccount.findUniqueOrThrow({ where: { email: config.OWNER_EMAIL } });
    expect(account).toMatchObject({ userId: session!.user.id, status: "ACTIVE", creditLimitCents: 0 });
  });

  it("refuses a Google account nobody invited: no user, no session, a reason on the sign-in page", async () => {
    const { location, session } = await signInAs({ sub: "google-stranger", email: "stranger@example.test", name: "Stranger" });

    expect(location.pathname).toBe("/sign-in");
    expect(location.searchParams.get("error")).toBe("not_invited");
    expect(session).toBeNull();
    expect(await db.user.count()).toBe(0);
    expect(await db.session.count()).toBe(0);
    expect(await db.customerAccount.count()).toBe(0);
  });

  it("signs an invited customer in as CUSTOMER and links their account", async () => {
    const invited = await createCustomer("invited@example.test");
    const { location, session } = await signInAs({ sub: "google-invited", email: "Invited@Example.test", name: "Invited" });

    expect(location.pathname).toBe("/");
    expect(session?.user).toMatchObject({ email: "invited@example.test", role: "CUSTOMER" });
    expect((await db.customerAccount.findUniqueOrThrow({ where: { id: invited.id } })).userId).toBe(session!.user.id);
  });

  it("refuses a DISABLED customer who has never signed in", async () => {
    const customer = await createCustomer("off@example.test");
    await db.customerAccount.update({ where: { id: customer.id }, data: { status: "DISABLED" } });

    const { location, session } = await signInAs({ sub: "google-off", email: "off@example.test", name: "Off" });

    expect(location.pathname).toBe("/sign-in");
    expect(location.searchParams.get("error")).toBe("account_disabled");
    expect(session).toBeNull();
    expect(await db.user.count()).toBe(0);
  });

  it("refuses a returning customer once they are DISABLED, and lets them back in when re-enabled", async () => {
    const customer = await createCustomer("regular@example.test");
    const person: GooglePerson = { sub: "google-regular", email: "regular@example.test", name: "Regular" };
    expect((await signInAs(person)).session).not.toBeNull();

    await db.customerAccount.update({ where: { id: customer.id }, data: { status: "DISABLED" } });
    const sessionsBefore = await db.session.count();
    const refused = await signInAs(person);
    expect(refused.location.pathname).toBe("/sign-in");
    expect(refused.location.searchParams.get("error")).toBe("account_disabled");
    expect(refused.session).toBeNull();
    expect(await db.session.count()).toBe(sessionsBefore);

    await db.customerAccount.update({ where: { id: customer.id }, data: { status: "ACTIVE" } });
    expect((await signInAs(person)).session?.user.email).toBe("regular@example.test");
  });

  it("refuses an invited address that Google has not verified", async () => {
    await createCustomer("unverified@example.test");
    const { location, session } = await signInAs({
      sub: "google-unverified",
      email: "unverified@example.test",
      name: "Unverified",
      emailVerified: false,
    });
    expect(location.pathname).toBe("/sign-in");
    expect(location.searchParams.get("error")).toBe("email_not_verified");
    expect(session).toBeNull();
    expect(await db.user.count()).toBe(0);
  });

  it("never lets the client choose a role", async () => {
    await createCustomer("invited@example.test");
    const { session, cookie } = await signInAs({ sub: "google-invited", email: "invited@example.test", name: "Invited" });

    const response = await auth.handler(
      new Request(`${BASE}/api/auth/update-user`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE, cookie },
        body: JSON.stringify({ role: "ADMIN" }),
      }),
    );
    expect(response.ok).toBe(false);
    expect((await db.user.findUniqueOrThrow({ where: { id: session!.user.id } })).role).toBe("CUSTOMER");
  });
});
