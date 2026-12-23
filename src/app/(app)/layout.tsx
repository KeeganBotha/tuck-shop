import { getAppAccess } from "./_data/access.service";
import { AccessBlocked } from "./_components/AccessBlocked";

// The signed-in gate for everything under (app). Redirects to /sign-in when
// there is no session (inside verifySession). This is UX: every service
// checks the session and the role again for itself (PATTERNS §2).
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const access = await getAppAccess();
  if (access.state === "BLOCKED") return <AccessBlocked />;
  return children;
}
