/**
 * Firestore compatibility shim — translates Firestore-style calls into REST API
 * calls against the FastAPI backend. Real-time listeners (`onSnapshot`) attach
 * to a WebSocket bus that mirrors the backend's `broadcast()` events.
 *
 * Supported APIs:
 * - collection, doc, getDoc, getDocs, getDocFromServer, getDocsFromCache
 * - addDoc, setDoc, updateDoc, deleteDoc
 * - onSnapshot
 * - query, where, or, orderBy, limit, documentId
 * - serverTimestamp, increment, arrayUnion, arrayRemove, deleteField
 * - collectionGroup
 * - initializeFirestore
 */

import { api } from './api';
import { realtime } from './realtime';

// ===== Sentinels =====
export const _DELETE = Symbol('deleteField');
export const _SERVER_TS = Symbol('serverTimestamp');

export interface DocRef {
  __type: 'doc';
  collection: string;
  id: string;
  parent?: { collection: string; id: string };
}

export interface CollRef {
  __type: 'collection';
  collection: string;
  parent?: { collection: string; id: string };
}

export interface QueryRef {
  __type: 'query';
  source: CollRef | { __type: 'collectionGroup'; collection: string };
  constraints: Constraint[];
}

type Constraint =
  | { kind: 'where'; field: string; op: string; value: any }
  | { kind: 'or'; clauses: Constraint[][] }
  | { kind: 'orderBy'; field: string; dir: 'asc' | 'desc' }
  | { kind: 'limit'; n: number };

// ===== Init =====
export function initializeFirestore(_app?: any, _options?: any, _databaseId?: string): any {
  return { __shim: true };
}

export function getFirestore(_app?: any): any {
  return { __shim: true };
}

// ===== References =====
export function collection(_db: any, ...path: string[]): CollRef | DocRef {
  if (path.length === 1) {
    return { __type: 'collection', collection: path[0] };
  }
  // path: parent, parentId, sub, ...
  if (path.length === 3) {
    return {
      __type: 'collection',
      collection: path[2],
      parent: { collection: path[0], id: path[1] },
    } as CollRef;
  }
  throw new Error(`Unsupported collection path: ${path.join('/')}`);
}

export function collectionGroup(_db: any, name: string): QueryRef {
  return { __type: 'query', source: { __type: 'collectionGroup', collection: name }, constraints: [] };
}

export function doc(dbOrRef: any, ...path: string[]): DocRef {
  // Forms:
  //   doc(db, 'collection', 'id')
  //   doc(db, 'collection', 'id', 'sub', 'subId')
  //   doc(collectionRef)  -> auto-generated id
  //   doc(collectionRef, 'id')
  if (dbOrRef && dbOrRef.__type === 'collection') {
    const id = path[0] || _generateId();
    return {
      __type: 'doc',
      collection: dbOrRef.collection,
      id,
      parent: dbOrRef.parent,
    };
  }
  if (path.length === 2) {
    return { __type: 'doc', collection: path[0], id: path[1] };
  }
  if (path.length === 4) {
    return {
      __type: 'doc',
      collection: path[2],
      id: path[3],
      parent: { collection: path[0], id: path[1] },
    };
  }
  throw new Error(`Unsupported doc path: ${path.join('/')}`);
}

export function documentId(): string {
  return '__name__';
}

// ===== Query constraints =====
export function query(source: CollRef | QueryRef | DocRef, ...constraints: Constraint[]): QueryRef {
  let base: QueryRef;
  if ((source as any).__type === 'query') {
    base = source as QueryRef;
  } else {
    base = { __type: 'query', source: source as any, constraints: [] };
  }
  return { ...base, constraints: [...base.constraints, ...constraints] };
}

export function where(field: string, op: string, value: any): Constraint {
  return { kind: 'where', field, op, value };
}

export function or(...clauses: any[]): Constraint {
  // Each clause may be a single where() or another and/or expression
  const normalized = clauses.map((c) => (Array.isArray(c) ? c : [c]));
  return { kind: 'or', clauses: normalized };
}

export function orderBy(field: string, dir: 'asc' | 'desc' = 'asc'): Constraint {
  return { kind: 'orderBy', field, dir };
}

export function limit(n: number): Constraint {
  return { kind: 'limit', n };
}

// ===== FieldValue helpers =====
export function serverTimestamp() {
  return _SERVER_TS;
}
export function deleteField() {
  return _DELETE;
}
export function increment(n: number) {
  return { __op: 'increment', value: n };
}
export function arrayUnion(...values: any[]) {
  return { __op: 'arrayUnion', values };
}
export function arrayRemove(...values: any[]) {
  return { __op: 'arrayRemove', values };
}

// ===== URL builders =====
function _collectionUrl(collectionName: string, parent?: { collection: string; id: string }): string {
  const map: Record<string, string> = {
    users: '/api/users',
    teams: '/api/teams',
    clients: '/api/clients',
    projects: '/api/projects',
    tasks: '/api/tasks',
    notifications: '/api/notifications',
    attendance: '/api/attendance',
  };
  if (parent) {
    const parentUrl = map[parent.collection] || `/api/${parent.collection}`;
    return `${parentUrl}/${parent.id}/${collectionName}`;
  }
  return map[collectionName] || `/api/${collectionName}`;
}

function _docUrl(ref: DocRef): string {
  return `${_collectionUrl(ref.collection, ref.parent)}/${ref.id}`;
}

function _generateId(): string {
  return Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
}

// ===== Snapshot helpers =====
function _docSnapshot(data: any | null, ref: DocRef): DocSnapshot {
  return {
    id: ref.id,
    exists: () => data !== null && data !== undefined,
    data: () => (data ? _stripId(data) : undefined),
    ref,
    get: (field: string) => (data ? data[field] : undefined),
    metadata: { fromCache: false, hasPendingWrites: false },
  };
}

function _stripId(d: any): any {
  if (!d || typeof d !== 'object') return d;
  const { id: _id, ...rest } = d;
  return rest;
}

export interface DocSnapshot {
  id: string;
  exists: () => boolean;
  data: () => any;
  ref: DocRef;
  get: (field: string) => any;
  metadata: { fromCache: boolean; hasPendingWrites: boolean };
}

export interface QuerySnapshot {
  docs: DocSnapshot[];
  size: number;
  empty: boolean;
  forEach: (cb: (doc: DocSnapshot) => void) => void;
  metadata: { fromCache: boolean; hasPendingWrites: boolean };
}

function _arraySnapshot(arr: any[], collection: string, parent?: any): QuerySnapshot {
  const docs = arr.map((d) =>
    _docSnapshot(d, {
      __type: 'doc',
      collection,
      id: d.id,
      parent,
    } as DocRef),
  );
  return {
    docs,
    size: docs.length,
    empty: docs.length === 0,
    forEach: (cb) => docs.forEach(cb),
    metadata: { fromCache: false, hasPendingWrites: false },
  };
}

// ===== Reads =====
export async function getDoc(ref: DocRef): Promise<DocSnapshot> {
  try {
    const { data } = await api.get(_docUrl(ref));
    return _docSnapshot(data, ref);
  } catch (e: any) {
    if (e?.response?.status === 404) {
      return _docSnapshot(null, ref);
    }
    throw e;
  }
}

export const getDocFromServer = getDoc;

export async function getDocsFromCache(qOrRef: any): Promise<QuerySnapshot> {
  // Plain pass-through (no offline cache layer in the shim)
  return getDocs(qOrRef);
}

export async function getDocs(qOrRef: CollRef | QueryRef): Promise<QuerySnapshot> {
  const { url, params, collection: coll, parent, postFilter } = _buildListRequest(qOrRef);
  const { data } = await api.get(url, { params });
  let arr: any[] = Array.isArray(data) ? data : [];
  if (postFilter) arr = arr.filter(postFilter);
  return _arraySnapshot(arr, coll, parent);
}

function _buildListRequest(qOrRef: CollRef | QueryRef): {
  url: string;
  params: Record<string, any>;
  collection: string;
  parent?: any;
  postFilter?: (item: any) => boolean;
} {
  let constraints: Constraint[] = [];
  let collection: string;
  let parent: any | undefined;
  let isGroup = false;

  if ((qOrRef as any).__type === 'query') {
    const q = qOrRef as QueryRef;
    constraints = q.constraints;
    if ((q.source as any).__type === 'collectionGroup') {
      collection = (q.source as any).collection;
      isGroup = true;
    } else {
      const cref = q.source as CollRef;
      collection = cref.collection;
      parent = cref.parent;
    }
  } else {
    const cref = qOrRef as CollRef;
    collection = cref.collection;
    parent = cref.parent;
  }

  const params: Record<string, any> = {};
  let url: string;
  if (isGroup && collection === 'time_entries') {
    url = '/api/tasks-time-entries';
  } else {
    url = _collectionUrl(collection, parent);
  }

  // Translate constraints to query parameters
  const localFilters: ((item: any) => boolean)[] = [];
  let usedOr = false;

  for (const c of constraints) {
    if (c.kind === 'limit') params.limit = c.n;
    else if (c.kind === 'orderBy') params.orderBy = `${c.field}:${c.dir}`;
    else if (c.kind === 'where') _applyWhereParam(params, collection, c, localFilters);
    else if (c.kind === 'or') {
      // For server-side, encode disjunction as multiple filters with orFilter=true.
      usedOr = true;
      const flatClauses: { field: string; op: string; value: any }[] = [];
      for (const arr of c.clauses) {
        for (const sub of arr) {
          if (sub.kind === 'where') {
            flatClauses.push({ field: sub.field, op: sub.op, value: sub.value });
          }
        }
      }
      for (const cl of flatClauses) {
        _applyWhereParam(params, collection, { kind: 'where', ...cl } as any, localFilters);
      }
    }
  }

  if (usedOr) params.orFilter = true;

  let postFilter: ((item: any) => boolean) | undefined;
  if (localFilters.length > 0) {
    postFilter = (item) => localFilters.every((f) => f(item));
  }

  return { url, params, collection, parent, postFilter };
}

function _applyWhereParam(
  params: Record<string, any>,
  collection: string,
  c: { kind: 'where'; field: string; op: string; value: any },
  localFilters: ((item: any) => boolean)[],
) {
  // Map common (collection, field, op) tuples to backend query params.
  // Anything we don't map server-side falls back to client-side filtering.
  const f = c.field;
  const op = c.op;
  const v = c.value;

  // Tasks
  if (collection === 'tasks') {
    if (f === 'creatorId' && op === '==') return _set(params, 'creatorId', v);
    if (f === 'assigneeId' && op === '==') return _set(params, 'assigneeId', v);
    if (f === 'teamId' && op === '==') return _set(params, 'teamId', v);
    if (f === 'collaboratorIds' && op === 'array-contains') return _set(params, 'collaboratorContains', v);
    if (f === 'pendingCollaboratorIds' && op === 'array-contains') return _set(params, 'pendingCollaboratorContains', v);
    if (f === 'taggedDesignerIds' && op === 'array-contains') return _set(params, 'taggedDesignerContains', v);
  }
  // Notifications
  if (collection === 'notifications') {
    if (f === 'toUserId' && op === '==') return _set(params, 'toUserId', v);
    if (f === 'fromUserId' && op === '==') return _set(params, 'fromUserId', v);
    if (f === 'newTeamId' && op === '==') return _set(params, 'newTeamId', v);
  }
  // Users
  if (collection === 'users') {
    if (f === 'role' && op === '==') return _set(params, 'role', v);
    if (f === 'isTagMode' && op === '==') return _set(params, 'isTagMode', v);
    if (f === 'isLoggedIn' && op === '==') return _set(params, 'isLoggedIn', v);
    if (f === 'teamId' && op === '==') return _set(params, 'teamId', v);
    if (f === 'role' && op === 'in') {
      // Fallback to client-side
      localFilters.push((item) => Array.isArray(v) && v.includes(item.role));
      return;
    }
  }
  // Attendance
  if (collection === 'attendance') {
    if (f === 'userId' && op === '==') return _set(params, 'userId', v);
    if (f === 'date' && op === '==') return _set(params, 'date', v);
    if (f === 'teamId' && op === '==') return _set(params, 'teamId', v);
  }
  // Projects
  if (collection === 'projects') {
    if (f === 'creatorId' && op === '==') return localFilters.push((i) => i.creatorId === v);
    if (f === 'teamId' && op === '==') return localFilters.push((i) => i.teamId === v);
    if (f === 'collaboratorIds' && op === 'array-contains') {
      return localFilters.push((i) => Array.isArray(i.collaboratorIds) && i.collaboratorIds.includes(v));
    }
  }

  // Generic client-side fallback
  localFilters.push((item) => _applyOpClient(item, f, op, v));
}

function _set(params: Record<string, any>, key: string, value: any) {
  // For potential repeats keep last (server combines via orFilter for or() queries)
  params[key] = value;
}

function _applyOpClient(item: any, field: string, op: string, v: any): boolean {
  const cur = item?.[field];
  switch (op) {
    case '==':
      return cur === v;
    case '!=':
      return cur !== v;
    case '>':
      return cur > v;
    case '>=':
      return cur >= v;
    case '<':
      return cur < v;
    case '<=':
      return cur <= v;
    case 'in':
      return Array.isArray(v) && v.includes(cur);
    case 'not-in':
      return Array.isArray(v) && !v.includes(cur);
    case 'array-contains':
      return Array.isArray(cur) && cur.includes(v);
    case 'array-contains-any':
      return Array.isArray(cur) && Array.isArray(v) && v.some((x) => cur.includes(x));
    default:
      return true;
  }
}

// ===== Writes =====
function _resolveWritePayload(data: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  const deleteFields: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (v === _DELETE) {
      deleteFields.push(k);
      continue;
    }
    if (v === _SERVER_TS) {
      out[k] = Date.now();
      continue;
    }
    if (v && typeof v === 'object' && (v as any).__op === 'arrayUnion') {
      const target = _arrAddKey(k);
      out[target] = (v as any).values.length === 1 ? (v as any).values[0] : (v as any).values;
      continue;
    }
    if (v && typeof v === 'object' && (v as any).__op === 'arrayRemove') {
      const target = _arrRemKey(k);
      out[target] = (v as any).values.length === 1 ? (v as any).values[0] : (v as any).values;
      continue;
    }
    if (v && typeof v === 'object' && (v as any).__op === 'increment') {
      // Only fileCount supported server-side as increment helper
      if (k === 'fileCount') {
        out['incrementFileCount'] = (v as any).value;
      } else {
        out[k] = (v as any).value;
      }
      continue;
    }
    out[k] = v;
  }
  if (deleteFields.length > 0) {
    out.deleteFields = deleteFields;
  }
  return out;
}

function _arrAddKey(field: string): string {
  // Map common Firestore array fields to the backend's add* helpers
  const map: Record<string, string> = {
    collaboratorIds: 'addCollaboratorId',
    pendingCollaboratorIds: 'addPendingCollaboratorId',
    taggedDesignerIds: 'addTaggedDesignerId',
    feedbackTrail: 'addFeedbackTrailEntry',
    clientIds: 'addClientId',
    memberIds: 'addMemberId',
  };
  return map[field] || field;
}

function _arrRemKey(field: string): string {
  const map: Record<string, string> = {
    collaboratorIds: 'removeCollaboratorId',
    pendingCollaboratorIds: 'removePendingCollaboratorId',
    taggedDesignerIds: 'removeTaggedDesignerId',
    clientIds: 'removeClientId',
    memberIds: 'removeMemberId',
  };
  return map[field] || field;
}

export async function setDoc(ref: DocRef, data: any, _options?: any): Promise<void> {
  const payload = _resolveWritePayload(data);
  await api.put(_docUrl(ref), payload);
}

export async function updateDoc(ref: DocRef, data: any): Promise<void> {
  const payload = _resolveWritePayload(data);
  await api.patch(_docUrl(ref), payload);
}

export async function addDoc(coll: CollRef, data: any): Promise<DocRef> {
  const payload = _resolveWritePayload(data);
  const url = _collectionUrl(coll.collection, coll.parent);
  const { data: created } = await api.post(url, payload);
  return {
    __type: 'doc',
    collection: coll.collection,
    id: created.id,
    parent: coll.parent,
  };
}

export async function deleteDoc(ref: DocRef): Promise<void> {
  await api.delete(_docUrl(ref));
}

// ===== Snapshot subscriptions =====
type SnapHandler = (snap: any) => void;
type ErrHandler = (err: any) => void;

export function onSnapshot(
  qOrRef: CollRef | QueryRef | DocRef,
  next: SnapHandler | { next?: SnapHandler; error?: ErrHandler },
  errCb?: ErrHandler,
): () => void {
  const onNext: SnapHandler = typeof next === 'function' ? next : (next.next || (() => {}));
  const onErr: ErrHandler = typeof next === 'function' ? errCb || (() => {}) : next.error || (() => {});

  const isDoc = (qOrRef as any).__type === 'doc';
  const topic = isDoc
    ? _docTopic(qOrRef as DocRef)
    : _queryTopic(qOrRef as CollRef | QueryRef);

  let cache: Map<string, any> = new Map();
  let alive = true;

  const fetchInitial = async () => {
    try {
      if (isDoc) {
        const snap = await getDoc(qOrRef as DocRef);
        if (alive) onNext(snap);
      } else {
        const snap = await getDocs(qOrRef as any);
        if (!alive) return;
        cache = new Map(snap.docs.map((d) => [d.id, d.data() ? { id: d.id, ...d.data() } : { id: d.id }]));
        onNext(snap);
      }
    } catch (e) {
      if (alive) onErr(e);
    }
  };

  const handleEvent = async (event: string, data: any) => {
    if (!alive) return;
    if (isDoc) {
      const ref = qOrRef as DocRef;
      if (data?.id !== ref.id) return;
      // For doc subscription just refetch (cheap)
      try {
        const snap = await getDoc(ref);
        onNext(snap);
      } catch (e) {
        onErr(e);
      }
      return;
    }

    const { postFilter } = _buildListRequest(qOrRef as any);
    const passes = !postFilter || (data && postFilter(data));
    if (event === 'removed') {
      cache.delete(data.id);
    } else if (event === 'added' || event === 'modified') {
      if (passes) cache.set(data.id, data);
      else cache.delete(data.id);
    }
    const arr = Array.from(cache.values());
    const coll =
      (qOrRef as any).__type === 'query'
        ? (qOrRef as QueryRef).source.__type === 'collectionGroup'
          ? (qOrRef as any).source.collection
          : ((qOrRef as QueryRef).source as CollRef).collection
        : (qOrRef as CollRef).collection;
    onNext(_arraySnapshot(arr, coll));
  };

  const unsub = realtime.subscribe(topic, handleEvent);
  fetchInitial();

  return () => {
    alive = false;
    unsub();
  };
}

function _docTopic(ref: DocRef): string {
  if (ref.parent) return `${ref.parent.collection}/${ref.parent.id}/${ref.collection}`;
  return ref.collection;
}

function _queryTopic(qOrRef: CollRef | QueryRef): string {
  if ((qOrRef as any).__type === 'query') {
    const q = qOrRef as QueryRef;
    if ((q.source as any).__type === 'collectionGroup') {
      return (q.source as any).collection;
    }
    const cref = q.source as CollRef;
    if (cref.parent) return `${cref.parent.collection}/${cref.parent.id}/${cref.collection}`;
    return cref.collection;
  }
  const cref = qOrRef as CollRef;
  if (cref.parent) return `${cref.parent.collection}/${cref.parent.id}/${cref.collection}`;
  return cref.collection;
}

// Compatibility: Firestore's Timestamp class — the backend stores ms numbers.
export class Timestamp {
  constructor(public seconds: number, public nanoseconds: number) {}
  toMillis() {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6);
  }
  toDate() {
    return new Date(this.toMillis());
  }
  static fromMillis(ms: number) {
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6);
  }
  static fromDate(d: Date) {
    return Timestamp.fromMillis(d.getTime());
  }
  static now() {
    return Timestamp.fromMillis(Date.now());
  }
}
