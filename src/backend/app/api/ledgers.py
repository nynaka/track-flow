from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.ledger import (
    LessonCategory,
    LessonType,
    RetrospectiveFramework,
    RiskLevel,
    RiskStatus,
)
from app.schemas.ledger import (
    LessonLearnedCreate,
    LessonLearnedRead,
    LessonLearnedUpdate,
    RetrospectiveCreate,
    RetrospectiveRead,
    RetrospectiveTemplateCreate,
    RetrospectiveTemplateRead,
    RetrospectiveTemplateUpdate,
    RetrospectiveUpdate,
    RiskCreate,
    RiskRead,
    RiskUpdate,
)
from app.services import ledger_service

router = APIRouter(prefix="/ledgers", tags=["ledgers"])


# ---------------------------------------------------------------------------
# Retrospective Templates
# ---------------------------------------------------------------------------
@router.get(
    "/retrospective-templates",
    response_model=list[RetrospectiveTemplateRead],
    summary="振り返りひな形一覧取得",
)
def list_retrospective_templates(db: Session = Depends(get_db)) -> list[RetrospectiveTemplateRead]:
    rows = ledger_service.list_retrospective_templates(db)
    return [RetrospectiveTemplateRead.model_validate(r) for r in rows]


@router.post(
    "/retrospective-templates",
    response_model=RetrospectiveTemplateRead,
    status_code=status.HTTP_201_CREATED,
    summary="振り返りひな形作成",
)
def create_retrospective_template(
    payload: RetrospectiveTemplateCreate,
    db: Session = Depends(get_db),
) -> RetrospectiveTemplateRead:
    row = ledger_service.create_retrospective_template(db, payload)
    return RetrospectiveTemplateRead.model_validate(row)


@router.post(
    "/retrospective-templates/seed-defaults",
    response_model=list[RetrospectiveTemplateRead],
    status_code=status.HTTP_201_CREATED,
    summary="標準振り返りひな形（KPT/KPTA）を一括登録",
)
def seed_default_templates(db: Session = Depends(get_db)) -> list[RetrospectiveTemplateRead]:
    rows = ledger_service.seed_default_templates(db)
    return [RetrospectiveTemplateRead.model_validate(r) for r in rows]


@router.patch(
    "/retrospective-templates/{template_id}",
    response_model=RetrospectiveTemplateRead,
    summary="振り返りひな形更新",
)
def update_retrospective_template(
    template_id: int,
    payload: RetrospectiveTemplateUpdate,
    db: Session = Depends(get_db),
) -> RetrospectiveTemplateRead:
    row = ledger_service.update_retrospective_template(db, template_id, payload)
    return RetrospectiveTemplateRead.model_validate(row)


@router.delete(
    "/retrospective-templates/{template_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="振り返りひな形削除",
)
def delete_retrospective_template(
    template_id: int, db: Session = Depends(get_db)
) -> Response:
    ledger_service.delete_retrospective_template(db, template_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Retrospectives
# ---------------------------------------------------------------------------
@router.get(
    "/retrospectives",
    response_model=list[RetrospectiveRead],
    summary="振り返り一覧取得",
)
def list_retrospectives(
    task_id: int | None = Query(default=None),
    framework: RetrospectiveFramework | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[RetrospectiveRead]:
    return ledger_service.list_retrospectives(db, task_id=task_id, framework=framework, q=q)


@router.post(
    "/retrospectives",
    response_model=RetrospectiveRead,
    status_code=status.HTTP_201_CREATED,
    summary="振り返り作成",
)
def create_retrospective(
    payload: RetrospectiveCreate,
    db: Session = Depends(get_db),
) -> RetrospectiveRead:
    return ledger_service.create_retrospective(db, payload)


@router.get(
    "/retrospectives/{retrospective_id}",
    response_model=RetrospectiveRead,
    summary="振り返り詳細取得",
)
def get_retrospective(
    retrospective_id: int, db: Session = Depends(get_db)
) -> RetrospectiveRead:
    return ledger_service.get_retrospective(db, retrospective_id)


@router.patch(
    "/retrospectives/{retrospective_id}",
    response_model=RetrospectiveRead,
    summary="振り返り更新",
)
def update_retrospective(
    retrospective_id: int,
    payload: RetrospectiveUpdate,
    db: Session = Depends(get_db),
) -> RetrospectiveRead:
    return ledger_service.update_retrospective(db, retrospective_id, payload)


@router.delete(
    "/retrospectives/{retrospective_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="振り返り削除",
)
def delete_retrospective(
    retrospective_id: int, db: Session = Depends(get_db)
) -> Response:
    ledger_service.delete_retrospective(db, retrospective_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Lessons Learned
# ---------------------------------------------------------------------------
@router.get(
    "/lessons",
    response_model=list[LessonLearnedRead],
    summary="教訓台帳一覧取得",
)
def list_lessons(
    task_id: int | None = Query(default=None),
    retrospective_id: int | None = Query(default=None),
    lesson_type: LessonType | None = Query(default=None),
    category: LessonCategory | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[LessonLearnedRead]:
    return ledger_service.list_lessons(
        db,
        task_id=task_id,
        retrospective_id=retrospective_id,
        lesson_type=lesson_type,
        category=category,
        q=q,
    )


@router.post(
    "/lessons",
    response_model=LessonLearnedRead,
    status_code=status.HTTP_201_CREATED,
    summary="教訓作成",
)
def create_lesson(
    payload: LessonLearnedCreate,
    db: Session = Depends(get_db),
) -> LessonLearnedRead:
    return ledger_service.create_lesson(db, payload)


@router.get(
    "/lessons/{lesson_id}",
    response_model=LessonLearnedRead,
    summary="教訓詳細取得",
)
def get_lesson(lesson_id: int, db: Session = Depends(get_db)) -> LessonLearnedRead:
    return ledger_service.get_lesson(db, lesson_id)


@router.patch(
    "/lessons/{lesson_id}",
    response_model=LessonLearnedRead,
    summary="教訓更新",
)
def update_lesson(
    lesson_id: int,
    payload: LessonLearnedUpdate,
    db: Session = Depends(get_db),
) -> LessonLearnedRead:
    return ledger_service.update_lesson(db, lesson_id, payload)


@router.delete(
    "/lessons/{lesson_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="教訓削除",
)
def delete_lesson(lesson_id: int, db: Session = Depends(get_db)) -> Response:
    ledger_service.delete_lesson(db, lesson_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Risks
# ---------------------------------------------------------------------------
@router.get(
    "/risks",
    response_model=list[RiskRead],
    summary="リスク管理台帳一覧取得",
)
def list_risks(
    task_id: int | None = Query(default=None),
    status_filter: RiskStatus | None = Query(default=None, alias="status"),
    probability: RiskLevel | None = Query(default=None),
    impact: RiskLevel | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[RiskRead]:
    return ledger_service.list_risks(
        db,
        task_id=task_id,
        status=status_filter,
        probability=probability,
        impact=impact,
        q=q,
    )


@router.post(
    "/risks",
    response_model=RiskRead,
    status_code=status.HTTP_201_CREATED,
    summary="リスク作成",
)
def create_risk(
    payload: RiskCreate,
    db: Session = Depends(get_db),
) -> RiskRead:
    return ledger_service.create_risk(db, payload)


@router.get(
    "/risks/{risk_id}",
    response_model=RiskRead,
    summary="リスク詳細取得",
)
def get_risk(risk_id: int, db: Session = Depends(get_db)) -> RiskRead:
    return ledger_service.get_risk(db, risk_id)


@router.patch(
    "/risks/{risk_id}",
    response_model=RiskRead,
    summary="リスク更新",
)
def update_risk(
    risk_id: int,
    payload: RiskUpdate,
    db: Session = Depends(get_db),
) -> RiskRead:
    return ledger_service.update_risk(db, risk_id, payload)


@router.delete(
    "/risks/{risk_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="リスク削除",
)
def delete_risk(risk_id: int, db: Session = Depends(get_db)) -> Response:
    ledger_service.delete_risk(db, risk_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
