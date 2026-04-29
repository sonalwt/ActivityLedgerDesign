from datetime import datetime
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, auth as auth_lib
from ..database import get_db
from ..serializers import project_to_dict, project_resource_to_dict
from ..ws import broadcast

router = APIRouter(prefix="/api/projects", tags=["projects"])


def _now_ms() -> int:
    return int(datetime.utcnow().timestamp() * 1000)


@router.get("")
def list_projects(db: Session = Depends(get_db),
                  user: models.User = Depends(auth_lib.get_current_user)):
    return [project_to_dict(p) for p in db.query(models.Project).all()]


@router.get("/{project_id}")
def get_project(project_id: str, db: Session = Depends(get_db),
                user: models.User = Depends(auth_lib.get_current_user)):
    p = db.query(models.Project).filter(models.Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    return project_to_dict(p)


@router.post("")
def create_project(payload: Dict[str, Any], db: Session = Depends(get_db),
                   user: models.User = Depends(auth_lib.get_current_user)):
    p = models.Project(
        name=payload.get("name"),
        client_id=payload.get("clientId"),
        team_id=payload.get("teamId"),
        creator_id=payload.get("creatorId") or user.id,
        collaborator_ids=list(payload.get("collaboratorIds") or []),
        status=payload.get("status") or "active",
        created_at=payload.get("createdAt") or _now_ms(),
        updated_at=payload.get("updatedAt"),
    )
    if payload.get("id"):
        p.id = payload["id"]
    db.add(p)
    db.commit()
    db.refresh(p)
    broadcast("projects", "added", project_to_dict(p))
    return project_to_dict(p)


@router.put("/{project_id}")
def upsert_project(project_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                   user: models.User = Depends(auth_lib.get_current_user)):
    p = db.query(models.Project).filter(models.Project.id == project_id).first()
    is_new = p is None
    if is_new:
        p = models.Project(id=project_id, creator_id=payload.get("creatorId") or user.id,
                           created_at=_now_ms(), client_id=payload.get("clientId") or "",
                           team_id=payload.get("teamId") or "", name=payload.get("name") or "")
        db.add(p)
    _apply(p, payload)
    db.commit()
    db.refresh(p)
    broadcast("projects", "added" if is_new else "modified", project_to_dict(p))
    return project_to_dict(p)


@router.patch("/{project_id}")
def update_project(project_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                   user: models.User = Depends(auth_lib.get_current_user)):
    p = db.query(models.Project).filter(models.Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    _apply(p, payload)
    db.commit()
    db.refresh(p)
    broadcast("projects", "modified", project_to_dict(p))
    return project_to_dict(p)


@router.delete("/{project_id}")
def delete_project(project_id: str, db: Session = Depends(get_db),
                   user: models.User = Depends(auth_lib.get_current_user)):
    p = db.query(models.Project).filter(models.Project.id == project_id).first()
    if not p:
        return {"ok": True}
    payload = project_to_dict(p)
    db.delete(p)
    db.commit()
    broadcast("projects", "removed", payload)
    return {"ok": True}


def _apply(p: models.Project, payload: Dict[str, Any]):
    if "name" in payload and payload["name"] is not None:
        p.name = payload["name"]
    if "clientId" in payload and payload["clientId"] is not None:
        p.client_id = payload["clientId"]
    if "teamId" in payload and payload["teamId"] is not None:
        p.team_id = payload["teamId"]
    if "creatorId" in payload and payload["creatorId"] is not None:
        p.creator_id = payload["creatorId"]
    if "status" in payload and payload["status"] is not None:
        p.status = payload["status"]
    if "collaboratorIds" in payload and isinstance(payload["collaboratorIds"], list):
        p.collaborator_ids = list(payload["collaboratorIds"])
    if "updatedAt" in payload:
        p.updated_at = payload["updatedAt"]
    add_c = payload.get("addCollaboratorId")
    if add_c:
        cur = list(p.collaborator_ids or [])
        if add_c not in cur:
            cur.append(add_c)
            p.collaborator_ids = cur
    rem_c = payload.get("removeCollaboratorId")
    if rem_c:
        p.collaborator_ids = [x for x in (p.collaborator_ids or []) if x != rem_c]


# ===== Project Resources (subcollection) =====

@router.get("/{project_id}/resources")
def list_resources(project_id: str, db: Session = Depends(get_db),
                   user: models.User = Depends(auth_lib.get_current_user)):
    rows = db.query(models.ProjectResource).filter(models.ProjectResource.project_id == project_id).all()
    return [project_resource_to_dict(r) for r in rows]


@router.post("/{project_id}/resources")
def create_resource(project_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                    user: models.User = Depends(auth_lib.get_current_user)):
    r = models.ProjectResource(
        project_id=project_id,
        name=payload.get("name"),
        url=payload.get("url"),
        description=payload.get("description"),
        is_important=bool(payload.get("isImportant")),
        uploaded_by=payload.get("uploadedBy") or user.id,
        uploaded_by_name=payload.get("uploadedByName") or user.full_name,
        uploaded_at=payload.get("uploadedAt") or _now_ms(),
    )
    if payload.get("id"):
        r.id = payload["id"]
    db.add(r)
    db.commit()
    db.refresh(r)
    broadcast(f"projects/{project_id}/resources", "added", project_resource_to_dict(r))
    return project_resource_to_dict(r)


@router.put("/{project_id}/resources/{resource_id}")
def upsert_resource(project_id: str, resource_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                    user: models.User = Depends(auth_lib.get_current_user)):
    r = db.query(models.ProjectResource).filter(models.ProjectResource.id == resource_id).first()
    is_new = r is None
    if is_new:
        r = models.ProjectResource(id=resource_id, project_id=project_id, name=payload.get("name") or "")
        db.add(r)
    for k, v in payload.items():
        _apply_resource(r, k, v)
    db.commit()
    db.refresh(r)
    broadcast(f"projects/{project_id}/resources", "added" if is_new else "modified", project_resource_to_dict(r))
    return project_resource_to_dict(r)


@router.patch("/{project_id}/resources/{resource_id}")
def update_resource(project_id: str, resource_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                    user: models.User = Depends(auth_lib.get_current_user)):
    r = db.query(models.ProjectResource).filter(models.ProjectResource.id == resource_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Resource not found")
    for k, v in payload.items():
        _apply_resource(r, k, v)
    db.commit()
    db.refresh(r)
    broadcast(f"projects/{project_id}/resources", "modified", project_resource_to_dict(r))
    return project_resource_to_dict(r)


@router.delete("/{project_id}/resources/{resource_id}")
def delete_resource(project_id: str, resource_id: str, db: Session = Depends(get_db),
                    user: models.User = Depends(auth_lib.get_current_user)):
    r = db.query(models.ProjectResource).filter(models.ProjectResource.id == resource_id).first()
    if not r:
        return {"ok": True}
    payload = project_resource_to_dict(r)
    db.delete(r)
    db.commit()
    broadcast(f"projects/{project_id}/resources", "removed", payload)
    return {"ok": True}


def _apply_resource(r: models.ProjectResource, key: str, value: Any):
    mapping = {
        "name": "name",
        "url": "url",
        "description": "description",
        "isImportant": "is_important",
        "uploadedBy": "uploaded_by",
        "uploadedByName": "uploaded_by_name",
        "uploadedAt": "uploaded_at",
    }
    if key in mapping:
        setattr(r, mapping[key], value)
