/**
 * Paywall enforcement is always active. Admin bypass is handled by caller via isUserAdmin.
 */
export function areExportPaywallsDisabled(): boolean {
  return false
}
