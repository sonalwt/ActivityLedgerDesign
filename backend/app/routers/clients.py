from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, auth as auth_lib
from ..database import get_db
from ..serializers import client_to_dict
from ..ws import broadcast

router = APIRouter(prefix="/api/clients", tags=["clients"])


@router.get("")
def list_clients(db: Session = Depends(get_db),
                 user: models.User = Depends(auth_lib.get_current_user)):
    return [client_to_dict(c) for c in db.query(models.Client).all()]


@router.post("")
def create_client(payload: Dict[str, Any], db: Session = Depends(get_db),
                  user: models.User = Depends(auth_lib.get_current_user)):
    c = models.Client(name=payload.get("name"))
    if payload.get("id"):
        c.id = payload["id"]
    db.add(c)
    db.commit()
    db.refresh(c)
    broadcast("clients", "added", client_to_dict(c))
    return client_to_dict(c)


@router.put("/{client_id}")
def upsert_client(client_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                  user: models.User = Depends(auth_lib.get_current_user)):
    c = db.query(models.Client).filter(models.Client.id == client_id).first()
    is_new = c is None
    if is_new:
        c = models.Client(id=client_id)
        db.add(c)
    if "name" in payload and payload["name"] is not None:
        c.name = payload["name"]
    db.commit()
    db.refresh(c)
    broadcast("clients", "added" if is_new else "modified", client_to_dict(c))
    return client_to_dict(c)


@router.patch("/{client_id}")
def update_client(client_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                  user: models.User = Depends(auth_lib.get_current_user)):
    c = db.query(models.Client).filter(models.Client.id == client_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Client not found")
    if "name" in payload and payload["name"] is not None:
        c.name = payload["name"]
    db.commit()
    db.refresh(c)
    broadcast("clients", "modified", client_to_dict(c))
    return client_to_dict(c)


@router.delete("/{client_id}")
def delete_client(client_id: str, db: Session = Depends(get_db),
                  user: models.User = Depends(auth_lib.get_current_user)):
    c = db.query(models.Client).filter(models.Client.id == client_id).first()
    if not c:
        return {"ok": True}
    payload = client_to_dict(c)
    db.delete(c)
    db.commit()
    broadcast("clients", "removed", payload)
    return {"ok": True}
