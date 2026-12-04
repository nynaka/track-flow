from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.ledger import (
    ActionTarget,
    ChecklistPhase,
    LessonCategory,
    LessonType,
    RetrospectiveFramework,
    RiskLevel,
    RiskStatus,
)
from app.schemas.ledger import (
    ChecklistItemCreate,
    ChecklistItemRead,
    ChecklistItemUpdate,
    LessonLearnedCreate,
    LessonLearnedRead,
    LessonLearnedUpdate,
    RetrospectiveActionCreate,
    RetrospectiveActionFlagsUpdate,
    RetrospectiveActionRead,
    RetrospectiveActionUpdate,
    RetrospectiveCommentCheckRead,
    RetrospectiveCommentCheckToggle,
    RetrospectiveCreate,
    RetrospectiveRead,
    RetrospectiveUpdate,
    RiskCreate,
    RiskRead,
    RiskUpdate,
    TaskRetrospectiveBoardRead,
)
from app.services import ledger_service

router = APIRouter(prefix="/ledgers", tags=["ledgers"])


# ---------------------------------------------------------------------------
# Retrospectives (1 per task, KPTA)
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


@router.get(
    "/tasks/{task_id}/retrospective",
    response_model=TaskRetrospectiveBoardRead,
    summary="タスク別 KPTA 振り返りボード取得",
)
def get_task_retrospective_board(
    task_id: int, db: Session = Depends(get_db)
) -> TaskRetrospectiveBoardRead:
    return ledger_service.get_task_retrospective_board(db, task_id, ensure_exists=False)


@router.post(
    "/tasks/{task_id}/retrospective",
    response_model=TaskRetrospectiveBoardRead,
    summary="タスク別 KPTA 振り返りボード取得または初期作成",
)
def ensure_task_retrospective_board(
    task_id: int, db: Session = Depends(get_db)
) -> TaskRetrospectiveBoardRead:
    return ledger_service.get_task_retrospective_board(db, task_id, ensure_exists=True)


@router.put(
    "/retrospectives/{retrospective_id}/comment-checks",
    response_model=RetrospectiveCommentCheckRead,
    summary="振り返りコメント処理済みチェック切替",
)
def toggle_retrospective_comment_check(
    retrospective_id: int,
    payload: RetrospectiveCommentCheckToggle,
    db: Session = Depends(get_db),
) -> RetrospectiveCommentCheckRead:
    return ledger_service.toggle_retrospective_comment_check(db, retrospective_id, payload)


# ---------------------------------------------------------------------------
# Retrospective Actions & Candidates
# ---------------------------------------------------------------------------
@router.post(
    "/retrospectives/{retrospective_id}/actions",
    response_model=RetrospectiveActionRead,
    status_code=status.HTTP_201_CREATED,
    summary="振り返り Action 追加",
)
def create_retrospective_action(
    retrospective_id: int,
    payload: RetrospectiveActionCreate,
    db: Session = Depends(get_db),
) -> RetrospectiveActionRead:
    return ledger_service.create_retrospective_action(db, retrospective_id, payload)


@router.patch(
    "/retrospective-actions/{action_id}",
    response_model=RetrospectiveActionRead,
    summary="振り返り Action 更新",
)
def update_retrospective_action(
    action_id: int,
    payload: RetrospectiveActionUpdate,
    db: Session = Depends(get_db),
) -> RetrospectiveActionRead:
    return ledger_service.update_retrospective_action(db, action_id, payload)


@router.patch(
    "/retrospective-actions/{action_id}/flags",
    response_model=RetrospectiveActionRead,
    summary="振り返り Action の登録済み・反映済みフラグ更新",
)
def update_retrospective_action_flags(
    action_id: int,
    payload: RetrospectiveActionFlagsUpdate,
    db: Session = Depends(get_db),
) -> RetrospectiveActionRead:
    return ledger_service.update_retrospective_action_flags(db, action_id, payload)


@router.delete(
    "/retrospective-actions/{action_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="振り返り Action 削除",
)
def delete_retrospective_action(
    action_id: int, db: Session = Depends(get_db)
) -> Response:
    ledger_service.delete_retrospective_action(db, action_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/action-candidates",
    response_model=list[RetrospectiveActionRead],
    summary="台帳・ノート向け登録項目候補一覧取得",
)
def list_action_candidates(
    target: ActionTarget = Query(...),
    include_completed: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> list[RetrospectiveActionRead]:
    return ledger_service.list_action_candidates(
        db, target=target, include_completed=include_completed
    )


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


# ---------------------------------------------------------------------------
# Checklists (Phase-based)
# ---------------------------------------------------------------------------
@router.get(
    "/checklists",
    response_model=list[ChecklistItemRead],
    summary="チェックリスト台帳一覧取得",
)
def list_checklist_items(
    phase: ChecklistPhase | None = Query(default=None),
    task_id: int | None = Query(default=None),
    retrospective_id: int | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[ChecklistItemRead]:
    return ledger_service.list_checklist_items(
        db,
        phase=phase,
        task_id=task_id,
        retrospective_id=retrospective_id,
        q=q,
    )


@router.post(
    "/checklists",
    response_model=ChecklistItemRead,
    status_code=status.HTTP_201_CREATED,
    summary="チェックリスト項目作成",
)
def create_checklist_item(
    payload: ChecklistItemCreate,
    db: Session = Depends(get_db),
) -> ChecklistItemRead:
    return ledger_service.create_checklist_item(db, payload)


@router.get(
    "/checklists/{item_id}",
    response_model=ChecklistItemRead,
    summary="チェックリスト項目詳細取得",
)
def get_checklist_item(item_id: int, db: Session = Depends(get_db)) -> ChecklistItemRead:
    return ledger_service.get_checklist_item(db, item_id)


@router.patch(
    "/checklists/{item_id}",
    response_model=ChecklistItemRead,
    summary="チェックリスト項目更新",
)
def update_checklist_item(
    item_id: int,
    payload: ChecklistItemUpdate,
    db: Session = Depends(get_db),
) -> ChecklistItemRead:
    return ledger_service.update_checklist_item(db, item_id, payload)


@router.delete(
    "/checklists/{item_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="チェックリスト項目削除",
)
def delete_checklist_item(item_id: int, db: Session = Depends(get_db)) -> Response:
    ledger_service.delete_checklist_item(db, item_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
