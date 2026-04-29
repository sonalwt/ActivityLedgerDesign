// Firebase app shim - the real Firebase initialization is replaced with a no-op,
// since auth/firestore are routed through the backend.
export function initializeApp(_config?: any): any {
  return { name: 'shim' };
}
