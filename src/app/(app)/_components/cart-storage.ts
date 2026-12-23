// The cart lives in this browser tab only (sessionStorage): it reserves
// nothing and holds no money (SPEC rule 2). It is cleared on sign-out (rule
// 13) so the next person on a shared device never inherits it. The
// storefront reads and writes the same key.
export const CART_STORAGE_KEY = "tuckshop.cart.v1";

export function clearStoredCart(): void {
  try {
    window.sessionStorage.removeItem(CART_STORAGE_KEY);
  } catch {
    // Storage can be unavailable (private mode, blocked): then there is no cart to clear.
  }
}
