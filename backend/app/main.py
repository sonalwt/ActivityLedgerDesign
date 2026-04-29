import os
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

load_dotenv()

from .database import engine, Base
from .routers import auth as auth_router
from .routers import users as users_router
from .routers import teams as teams_router
from .routers import clients as clients_router
from .routers import projects as projects_router
from .routers import tasks as tasks_router
from .routers import notifications as notifications_router
from .routers import attendance as attendance_router
from .routers import realtime as realtime_router

Base.metadata.create_all(bind=engine)

app = FastAPI(title="ActivityLedger Design API", version="1.0.0")

frontend_url = os.getenv("FRONTEND_URL", "http://localhost:3000")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    max_age=3600,
)

app.include_router(auth_router.router)
app.include_router(users_router.router)
app.include_router(teams_router.router)
app.include_router(clients_router.router)
app.include_router(projects_router.router)
app.include_router(tasks_router.router)
app.include_router(notifications_router.router)
app.include_router(attendance_router.router)
app.include_router(realtime_router.router)


@app.get("/api/health")
def health():
    return {"ok": True}
