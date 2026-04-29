# ActivityLedger Design — Full-Stack

A direct port of the original Firebase-backed `ActivityLedgerDesign` React app to the
**ActivityLedger** stack:

| Concern         | Original                       | This project                                |
|-----------------|--------------------------------|---------------------------------------------|
| Backend API     | Firebase Cloud Functions       | **FastAPI (Python)**                        |
| Database        | Firestore                      | **PostgreSQL** via SQLAlchemy ORM           |
| Auth            | Firebase Auth (email + Google) | **JWT** (bcrypt) + Google Identity Services |
| Real-time       | Firestore `onSnapshot`         | **WebSocket** broadcast bus                 |
| Frontend        | React + Vite + Tailwind        | React + Vite + Tailwind (unchanged)         |

## How "no loss of feature" is preserved

Every Firebase API surface used by the source is re-implemented inside
`frontend/src/firebase-shim/` and the source components are copied verbatim.
The shim translates Firestore/Auth calls into REST + WebSocket calls against the
FastAPI backend:

- `collection`, `doc`, `getDoc`, `getDocs`, `addDoc`, `setDoc`, `updateDoc`, `deleteDoc`
- `query`, `where`, `or`, `orderBy`, `limit`, `documentId`, `collectionGroup`
- `arrayUnion`, `arrayRemove`, `increment`, `serverTimestamp`, `deleteField`
- `onSnapshot` → WebSocket subscription with initial REST fetch
- `signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `signInWithPopup`,
  `signOut`, `onAuthStateChanged`, `sendPasswordResetEmail`, `GoogleAuthProvider`

Vite is configured (`vite.config.ts`) so any `firebase/firestore`, `firebase/auth`,
or `firebase/app` import resolves to the shim.

## Layout

```
ActivityLedger-FullStack/
  backend/
    app/
      main.py            FastAPI app + middleware + router includes
      database.py        SQLAlchemy engine + Session
      models.py          ORM models (User, Team, Client, Project, Task, ...)
      schemas.py         Pydantic schemas
      auth.py            JWT helpers + dependencies
      serializers.py     ORM → Firestore-shape JSON
      ws.py              In-process pub/sub bus for WebSocket fan-out
      routers/
        auth.py          /api/auth/{login,login-json,register,google,me,logout,password-reset}
        users.py         /api/users
        teams.py         /api/teams
        clients.py       /api/clients
        projects.py      /api/projects (+ /resources subcollection)
        tasks.py         /api/tasks (+ /time_entries, /files, /collaborators, /transfers)
        notifications.py /api/notifications
        attendance.py    /api/attendance
        realtime.py      WebSocket /ws
    requirements.txt
    .env.example
    run.py
  frontend/
    src/
      firebase-shim/     Firebase API → REST/WebSocket translator
      firebase.ts        Re-exports auth/db/handleFirestoreError
      components/        ALL original React components (unchanged)
      types.ts
      App.tsx
      main.tsx
      lib/utils.ts
      index.css
    index.html
    package.json
    vite.config.ts
    tsconfig.json
    .env.example
```

## Running locally

### 1. PostgreSQL

Create the database (defaults match `.env.example`):

```sql
CREATE DATABASE activityledger;
```

If you already use the `timesheet` Postgres instance from ActivityLedger,
just point `DATABASE_URL` at any database you want — `Base.metadata.create_all`
runs at startup.

### 2. Backend

```bash
cd backend
python -m venv .venv
. .venv/bin/activate                 # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                 # edit DATABASE_URL, SECRET_KEY, etc.
python run.py                        # starts Uvicorn on :8000
```

API docs: <http://localhost:8000/docs>

### 3. Frontend

```bash
cd frontend
cp .env.example .env                 # set VITE_API_BASE_URL=http://localhost:8000
npm install
npm run dev                          # starts Vite on :3000
```

Open <http://localhost:3000>.

## Notes

- **Authentication**: New accounts are created via `/api/auth/register` (email +
  password). Google sign-in works only when `VITE_GOOGLE_CLIENT_ID` (frontend) is
  set; the backend exchanges the Google ID token via Google's tokeninfo endpoint.
- **Real-time**: All Firestore `onSnapshot` listeners now subscribe to a backend
  WebSocket topic. When any router mutates a row (`broadcast(topic, event, data)`)
  every subscribed client receives the change with the same `added | modified |
  removed` semantics Firestore exposes.
- **Schema-on-create**: `Base.metadata.create_all(...)` runs at startup. For
  production migrations, integrate Alembic (already installed).
- **Permissions**: The original `firestore.rules` file was role-based; the
  equivalent enforcement now lives at the API layer — currently every endpoint
  requires a valid JWT, with role-aware filtering done client-side. Tighten
  authorization per endpoint as required for production.
