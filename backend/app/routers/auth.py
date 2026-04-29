import os
from datetime import datetime
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Form
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from .. import models, schemas, auth as auth_lib
from ..database import get_db
from ..serializers import user_to_dict
from ..ws import broadcast

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _now_ms() -> int:
    return int(datetime.utcnow().timestamp() * 1000)


@router.post("/register")
def register(payload: schemas.RegisterRequest, db: Session = Depends(get_db)):
    existing = db.query(models.User).filter(models.User.email == payload.email).first()
    if existing:
        raise HTTPException(status_code=400, detail="auth/email-already-in-use")
    if payload.role not in ("Admin", "Team Leader", "Designer"):
        raise HTTPException(status_code=400, detail="Invalid role")
    user = models.User(
        full_name=payload.fullName,
        email=payload.email,
        hashed_password=auth_lib.hash_password(payload.password),
        auth_provider="password",
        role=payload.role,
        team_id=payload.teamId,
        status="active",
        is_logged_in=True,
        created_at=_now_ms(),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = auth_lib.create_access_token({"sub": user.id})
    user_dict = user_to_dict(user)
    broadcast("users", "added", user_dict)
    return {"access_token": token, "token_type": "bearer", "user": user_dict}


@router.post("/login")
def login(
    db: Session = Depends(get_db),
    email: Optional[str] = Form(None),
    password: Optional[str] = Form(None),
    username: Optional[str] = Form(None),  # OAuth2PasswordRequestForm uses 'username'
):
    # Accept either 'email' or 'username' field — OAuth2 form uses username
    login_email = email or username
    if not login_email or not password:
        raise HTTPException(status_code=400, detail="Email and password required")
    user = db.query(models.User).filter(models.User.email == login_email).first()
    if not user or not user.hashed_password or not auth_lib.verify_password(password, user.hashed_password):
        raise HTTPException(status_code=401, detail="auth/invalid-credential")
    user.is_logged_in = True
    user.last_active = _now_ms()
    db.commit()
    db.refresh(user)
    token = auth_lib.create_access_token({"sub": user.id})
    user_dict = user_to_dict(user)
    broadcast("users", "modified", user_dict)
    return {"access_token": token, "token_type": "bearer", "user": user_dict}


@router.post("/login-json")
def login_json(payload: schemas.LoginRequest, db: Session = Depends(get_db)):
    return login(db=db, email=payload.email, password=payload.password)


@router.post("/google")
def google_login(payload: schemas.GoogleAuthRequest, db: Session = Depends(get_db)):
    """Validate a Google ID token via Google's tokeninfo endpoint, create or fetch user."""
    id_token = payload.idToken
    if not id_token:
        raise HTTPException(status_code=400, detail="Missing idToken")
    try:
        with httpx.Client(timeout=5.0) as client:
            resp = client.get(
                "https://oauth2.googleapis.com/tokeninfo",
                params={"id_token": id_token},
            )
        if resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Invalid Google token")
        info = resp.json()
        email = info.get("email")
        name = info.get("name") or (email.split("@")[0] if email else "User")
        if not email:
            raise HTTPException(status_code=401, detail="Google token missing email")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Google verification failed: {e}")

    user = db.query(models.User).filter(models.User.email == email).first()
    if not user:
        if not payload.role:
            raise HTTPException(status_code=400, detail="Please select a role to create your account.")
        user = models.User(
            full_name=name,
            email=email,
            hashed_password=None,
            auth_provider="google",
            role=payload.role,
            status="active",
            is_logged_in=True,
            created_at=_now_ms(),
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        broadcast("users", "added", user_to_dict(user))
    else:
        user.is_logged_in = True
        user.last_active = _now_ms()
        db.commit()
        db.refresh(user)
        broadcast("users", "modified", user_to_dict(user))

    token = auth_lib.create_access_token({"sub": user.id})
    return {"access_token": token, "token_type": "bearer", "user": user_to_dict(user)}


@router.post("/logout")
def logout(
    db: Session = Depends(get_db),
    user: models.User = Depends(auth_lib.get_current_user),
):
    user.is_logged_in = False
    db.commit()
    db.refresh(user)
    broadcast("users", "modified", user_to_dict(user))
    return {"ok": True}


@router.post("/password-reset")
def password_reset(email: str = Form(...), db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.email == email).first()
    if not user:
        # Always succeed to avoid enumeration
        return {"ok": True}
    # Real implementation would send an email — stubbed for parity.
    return {"ok": True, "message": "If the email exists, a reset link has been sent."}


@router.get("/me")
def me(user: models.User = Depends(auth_lib.get_current_user)):
    return user_to_dict(user)
