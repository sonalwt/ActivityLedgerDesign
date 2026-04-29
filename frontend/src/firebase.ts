/**
 * Drop-in replacement for the original Firebase init module. Components import
 * `auth`, `db`, `handleFirestoreError`, and `OperationType` from here exactly as
 * they did against the original Firebase SDK. The shim layer underneath
 * translates Firestore/Auth calls into REST/WebSocket calls against the
 * FastAPI backend.
 */
import { getAuth } from './firebase-shim/auth';
import { initializeFirestore } from './firebase-shim/firestore';

export const auth = getAuth();
export const db = initializeFirestore();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const message = error instanceof Error ? error.message : String(error);
  console.error('API Error:', JSON.stringify({ error: message, operationType, path }));
  // Re-throw for downstream catch blocks (matches original behavior)
  throw new Error(JSON.stringify({ error: message, operationType, path }));
}
