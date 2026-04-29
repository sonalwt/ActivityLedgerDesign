from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func

from .. import models, schemas, auth as auth_lib
from ..database import get_db
from ..serializers import team_to_dict
from ..ws import broadcast

router = APIRouter(prefix="/api/teams", tags=["teams"])


@router.get("")
def list_teams(db: Session = Depends(get_db)):
    rows = db.query(models.Team).all()
    return [team_to_dict(r) for r in rows]


@router.get("/{team_id}")
def get_team(team_id: str, db: Session = Depends(get_db)):
    t = db.query(models.Team).filter(models.Team.id == team_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Team not found")
    return team_to_dict(t)


@router.post("")
def create_team(payload: Dict[str, Any], db: Session = Depends(get_db),
                user: models.User = Depends(auth_lib.get_current_user)):
    t = models.Team(
        name=payload.get("name"),
        leader_id=payload.get("leaderId"),
        member_ids=list(payload.get("memberIds") or []),
        client_ids=list(payload.get("clientIds") or []),
    )
    if "id" in payload and payload["id"]:
        t.id = payload["id"]
    db.add(t)
    db.commit()
    db.refresh(t)
    broadcast("teams", "added", team_to_dict(t))
    return team_to_dict(t)


@router.put("/{team_id}")
def upsert_team(team_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                user: models.User = Depends(auth_lib.get_current_user)):
    t = db.query(models.Team).filter(models.Team.id == team_id).first()
    is_new = t is None
    if is_new:
        t = models.Team(id=team_id)
        db.add(t)
    _apply(t, payload)
    db.commit()
    db.refresh(t)
    broadcast("teams", "added" if is_new else "modified", team_to_dict(t))
    return team_to_dict(t)


@router.patch("/{team_id}")
def update_team(team_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                user: models.User = Depends(auth_lib.get_current_user)):
    t = db.query(models.Team).filter(models.Team.id == team_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Team not found")
    _apply(t, payload)
    db.commit()
    db.refresh(t)
    broadcast("teams", "modified", team_to_dict(t))
    return team_to_dict(t)


@router.delete("/{team_id}")
def delete_team(team_id: str, db: Session = Depends(get_db),
                user: models.User = Depends(auth_lib.get_current_user)):
    t = db.query(models.Team).filter(models.Team.id == team_id).first()
    if not t:
        return {"ok": True}
    payload = team_to_dict(t)
    db.delete(t)
    db.commit()
    broadcast("teams", "removed", payload)
    return {"ok": True}


def _apply(t: models.Team, payload: Dict[str, Any]):
    if "name" in payload and payload["name"] is not None:
        t.name = payload["name"]
    if "leaderId" in payload:
        t.leader_id = payload["leaderId"]
    if "memberIds" in payload and isinstance(payload["memberIds"], list):
        t.member_ids = list(payload["memberIds"])
    if "clientIds" in payload and isinstance(payload["clientIds"], list):
        t.client_ids = list(payload["clientIds"])
    add_c = payload.get("addClientId")
    if add_c:
        cur = list(t.client_ids or [])
        if add_c not in cur:
            cur.append(add_c)
            t.client_ids = cur
    rem_c = payload.get("removeClientId")
    if rem_c:
        t.client_ids = [x for x in (t.client_ids or []) if x != rem_c]
    add_m = payload.get("addMemberId")
    if add_m:
        cur = list(t.member_ids or [])
        if add_m not in cur:
            cur.append(add_m)
            t.member_ids = cur
    rem_m = payload.get("removeMemberId")
    if rem_m:
        t.member_ids = [x for x in (t.member_ids or []) if x != rem_m]
