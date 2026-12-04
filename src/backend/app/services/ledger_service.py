from collections import defaultdict, deque
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.exceptions import AppError
from app.models.comment import TaskComment, WorkItemComment
from app.models.ledger import (
    ActionTarget,
    ChecklistItem,
    ChecklistPhase,
    CommentSourceType,
    LessonCategory,
    LessonLearned,
    LessonType,
    Retrospective,
    RetrospectiveAction,
    RetrospectiveCommentCheck,
    RetrospectiveFramework,
    Risk,
    RiskLevel,
    RiskStatus,
)
from app.models.task import Task
from app.models.work_item import WorkItem
from app.schemas.ledger import (
    CheckedRetrospectiveRef,
    ChecklistItemCreate,
    ChecklistItemRead,
    ChecklistItemUpdate,
    KptCommentItem,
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

CHECKLIST_PHASE_ORDER: dict[str, int] = {
    ChecklistPhase.REQUIREMENTS.value: 0,
    ChecklistPhase.BASIC_DESIGN.value: 1,
    ChecklistPhase.DETAILED_DESIGN.value: 2,
    ChecklistPhase.IMPLEMENTATION_ORIGINAL.value: 3,
    ChecklistPhase.IMPLEMENTATION_AI.value: 4,
    ChecklistPhase.AUTOMATED_TEST.value: 5,
    ChecklistPhase.MANUAL_TEST.value: 6,
    ChecklistPhase.INTEGRATION_ACCEPTANCE_TEST.value: 7,
}


def _ensure_task_exists(db: Session, task_id: int) -> Task:
    task = db.get(Task, task_id)
    if task is None:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定されたタスクが見つかりません。",
            details={"task_id": task_id},
        )
    return task


def _ensure_retrospective_exists(db: Session, retrospective_id: int) -> Retrospective:
    retro = db.get(Retrospective, retrospective_id)
    if retro is None:
        raise AppError(
            status_code=404,
            code="RETROSPECTIVE_NOT_FOUND",
            message="指定された振り返りが見つかりません。",
            details={"retrospective_id": retrospective_id},
        )
    return retro


def _ensure_action_exists(db: Session, action_id: int) -> RetrospectiveAction:
    stmt = (
        select(RetrospectiveAction)
        .options(selectinload(RetrospectiveAction.retrospective).selectinload(Retrospective.task))
        .where(RetrospectiveAction.id == action_id)
    )
    action = db.scalars(stmt).first()
    if action is None:
        raise AppError(
            status_code=404,
            code="RETROSPECTIVE_ACTION_NOT_FOUND",
            message="指定されたアクションが見つかりません。",
            details={"action_id": action_id},
        )
    return action


def _matches_query(q: str | None, *fields: str | None) -> bool:
    if not q or not q.strip():
        return True
    tokens = [t.casefold() for t in q.replace("\u3000", " ").split() if t]
    if not tokens:
        return True
    haystack = "\n".join(f or "" for f in fields).casefold()
    return all(tok in haystack for tok in tokens)


def _collect_descendant_tasks(db: Session, root_task_id: int) -> dict[int, Task]:
    """Return mapping of {task_id: Task} for root_task_id and all its descendants."""
    all_tasks = db.scalars(select(Task)).all()
    children_map: dict[int | None, list[Task]] = defaultdict(list)
    by_id: dict[int, Task] = {}
    for t in all_tasks:
        by_id[t.id] = t
        children_map[t.parent_id].append(t)

    result: dict[int, Task] = {}
    if root_task_id not in by_id:
        return result

    queue: deque[int] = deque([root_task_id])
    while queue:
        current_id = queue.popleft()
        if current_id in result:
            continue
        result[current_id] = by_id[current_id]
        for child in children_map.get(current_id, []):
            if child.id not in result:
                queue.append(child.id)
    return result


# ---------------------------------------------------------------------------
# Retrospectives (1 per task, KPTA)
# ---------------------------------------------------------------------------
def _to_action_read(action: RetrospectiveAction) -> RetrospectiveActionRead:
    retro = action.retrospective
    return RetrospectiveActionRead(
        id=action.id,
        retrospective_id=action.retrospective_id,
        retrospective_title=retro.title if retro else "",
        task_id=retro.task_id if retro else None,
        task_title=retro.task.title if retro and retro.task else None,
        title=action.title,
        description=action.description,
        targets=action.targets,
        lesson_registered=action.lesson_registered,
        risk_registered=action.risk_registered,
        checklist_registered=action.checklist_registered,
        note_reflected=action.note_reflected,
        is_completed=action.is_completed,
        lesson_id=action.lesson_id,
        risk_id=action.risk_id,
        checklist_item_id=action.checklist_item_id,
        created_at=action.created_at,
        updated_at=action.updated_at,
    )


def _to_retrospective_read(r: Retrospective) -> RetrospectiveRead:
    return RetrospectiveRead(
        id=r.id,
        task_id=r.task_id,
        task_title=r.task.title if r.task else None,
        title=r.title,
        framework=RetrospectiveFramework(r.framework),
        content=r.content,
        retrospective_date=r.retrospective_date,
        actions_count=len(r.actions),
        created_at=r.created_at,
        updated_at=r.updated_at,
    )


def list_retrospectives(
    db: Session,
    task_id: int | None = None,
    framework: RetrospectiveFramework | None = None,
    q: str | None = None,
) -> list[RetrospectiveRead]:
    stmt = (
        select(Retrospective)
        .options(selectinload(Retrospective.task), selectinload(Retrospective.actions))
        .order_by(Retrospective.updated_at.desc(), Retrospective.id.desc())
    )
    if task_id is not None:
        stmt = stmt.where(Retrospective.task_id == task_id)
    if framework is not None:
        stmt = stmt.where(Retrospective.framework == framework.value)

    rows = db.scalars(stmt).all()
    results: list[RetrospectiveRead] = []
    for r in rows:
        action_texts = [f"{a.title}\n{a.description}" for a in r.actions]
        if _matches_query(
            q,
            r.title,
            r.content,
            r.task.title if r.task else None,
            *action_texts,
        ):
            results.append(_to_retrospective_read(r))
    return results


def get_retrospective(db: Session, retrospective_id: int) -> RetrospectiveRead:
    stmt = (
        select(Retrospective)
        .options(selectinload(Retrospective.task), selectinload(Retrospective.actions))
        .where(Retrospective.id == retrospective_id)
    )
    retro = db.scalars(stmt).first()
    if retro is None:
        raise AppError(
            status_code=404,
            code="RETROSPECTIVE_NOT_FOUND",
            message="指定された振り返りが見つかりません。",
            details={"retrospective_id": retrospective_id},
        )
    return _to_retrospective_read(retro)


def create_retrospective(db: Session, payload: RetrospectiveCreate) -> RetrospectiveRead:
    if payload.task_id is not None:
        _ensure_task_exists(db, payload.task_id)
        existing = db.scalars(
            select(Retrospective).where(Retrospective.task_id == payload.task_id)
        ).first()
        if existing is not None:
            raise AppError(
                status_code=409,
                code="RETROSPECTIVE_ALREADY_EXISTS",
                message="このタスクには既に振り返りが登録されています。",
                details={"task_id": payload.task_id, "retrospective_id": existing.id},
            )

    retro = Retrospective(
        task_id=payload.task_id,
        title=payload.title.strip(),
        framework=payload.framework.value,
        content=payload.content,
        retrospective_date=payload.retrospective_date,
    )
    db.add(retro)
    db.commit()
    return get_retrospective(db, retro.id)


def update_retrospective(
    db: Session, retrospective_id: int, payload: RetrospectiveUpdate
) -> RetrospectiveRead:
    retro = _ensure_retrospective_exists(db, retrospective_id)
    data = payload.model_dump(exclude_unset=True)

    if "task_id" in data:
        new_task_id = data["task_id"]
        if new_task_id is not None:
            _ensure_task_exists(db, new_task_id)
            existing = db.scalars(
                select(Retrospective).where(
                    Retrospective.task_id == new_task_id,
                    Retrospective.id != retrospective_id,
                )
            ).first()
            if existing is not None:
                raise AppError(
                    status_code=409,
                    code="RETROSPECTIVE_ALREADY_EXISTS",
                    message="指定されたタスクには既に別の振り返りが登録されています。",
                    details={"task_id": new_task_id, "retrospective_id": existing.id},
                )
        retro.task_id = new_task_id
    if "title" in data and data["title"] is not None:
        retro.title = data["title"].strip()
    if "framework" in data and data["framework"] is not None:
        retro.framework = RetrospectiveFramework(data["framework"]).value
    if "content" in data and data["content"] is not None:
        retro.content = data["content"]
    if "retrospective_date" in data:
        retro.retrospective_date = data["retrospective_date"]

    db.commit()
    return get_retrospective(db, retro.id)


def delete_retrospective(db: Session, retrospective_id: int) -> None:
    retro = _ensure_retrospective_exists(db, retrospective_id)
    db.delete(retro)
    db.commit()


def get_task_retrospective_board(
    db: Session, task_id: int, ensure_exists: bool = False
) -> TaskRetrospectiveBoardRead:
    task = _ensure_task_exists(db, task_id)

    retro = db.scalars(
        select(Retrospective)
        .options(
            selectinload(Retrospective.task),
            selectinload(Retrospective.actions)
            .selectinload(RetrospectiveAction.retrospective)
            .selectinload(Retrospective.task),
        )
        .where(Retrospective.task_id == task_id)
    ).first()

    if retro is None and ensure_exists:
        retro = Retrospective(
            task_id=task_id,
            title=f"{task.title} の振り返り",
            framework=RetrospectiveFramework.KPTA.value,
            content="",
            retrospective_date=date.today(),
        )
        db.add(retro)
        db.commit()
        retro = db.scalars(
            select(Retrospective)
            .options(
                selectinload(Retrospective.task),
                selectinload(Retrospective.actions)
                .selectinload(RetrospectiveAction.retrospective)
                .selectinload(Retrospective.task),
            )
            .where(Retrospective.id == retro.id)
        ).first()

    subtree_tasks = _collect_descendant_tasks(db, task_id)
    subtree_task_ids = list(subtree_tasks.keys())
    descendant_ids = {tid for tid in subtree_task_ids if tid != task_id}

    # Fetch all retrospectives in subtree to gather check statuses
    subtree_retros = db.scalars(
        select(Retrospective)
        .options(selectinload(Retrospective.task), selectinload(Retrospective.comment_checks))
        .where(Retrospective.task_id.in_(subtree_task_ids))
    ).all()

    checked_current_keys: set[tuple[str, int]] = set()
    checked_descendant_map: dict[tuple[str, int], list[CheckedRetrospectiveRef]] = defaultdict(list)

    for sr in subtree_retros:
        is_current = retro is not None and sr.id == retro.id
        for chk in sr.comment_checks:
            key = (chk.comment_type, chk.comment_id)
            if is_current:
                checked_current_keys.add(key)
            elif sr.task_id in descendant_ids:
                checked_descendant_map[key].append(
                    CheckedRetrospectiveRef(
                        retrospective_id=sr.id,
                        task_id=sr.task_id,
                        task_title=sr.task.title if sr.task else None,
                    )
                )

    kpt_comments: list[KptCommentItem] = []

    # Task comments in subtree
    task_comments = db.scalars(
        select(TaskComment)
        .where(TaskComment.task_id.in_(subtree_task_ids))
        .order_by(TaskComment.created_at.asc(), TaskComment.id.asc())
    ).all()
    for tc in task_comments:
        tags = tc.tags
        if not tags:
            continue
        key = (CommentSourceType.TASK_COMMENT.value, tc.id)
        t_obj = subtree_tasks[tc.task_id]
        kpt_comments.append(
            KptCommentItem(
                comment_type=CommentSourceType.TASK_COMMENT,
                comment_id=tc.id,
                task_id=tc.task_id,
                task_title=t_obj.title,
                is_descendant=tc.task_id != task_id,
                work_item_id=None,
                work_item_title=None,
                body=tc.body,
                tags=tags,
                created_at=tc.created_at,
                updated_at=tc.updated_at,
                checked_in_current=key in checked_current_keys,
                checked_in_descendants=checked_descendant_map.get(key, []),
            )
        )

    # Work item comments in subtree
    work_items = db.scalars(
        select(WorkItem).where(WorkItem.task_id.in_(subtree_task_ids))
    ).all()
    wi_map = {wi.id: wi for wi in work_items}
    if wi_map:
        wi_comments = db.scalars(
            select(WorkItemComment)
            .where(WorkItemComment.work_item_id.in_(list(wi_map.keys())))
            .order_by(WorkItemComment.created_at.asc(), WorkItemComment.id.asc())
        ).all()
        for wc in wi_comments:
            tags = wc.tags
            if not tags:
                continue
            wi = wi_map[wc.work_item_id]
            t_obj = subtree_tasks[wi.task_id]
            key = (CommentSourceType.WORK_ITEM_COMMENT.value, wc.id)
            kpt_comments.append(
                KptCommentItem(
                    comment_type=CommentSourceType.WORK_ITEM_COMMENT,
                    comment_id=wc.id,
                    task_id=wi.task_id,
                    task_title=t_obj.title,
                    is_descendant=wi.task_id != task_id,
                    work_item_id=wi.id,
                    work_item_title=wi.title,
                    body=wc.body,
                    tags=tags,
                    created_at=wc.created_at,
                    updated_at=wc.updated_at,
                    checked_in_current=key in checked_current_keys,
                    checked_in_descendants=checked_descendant_map.get(key, []),
                )
            )

    kpt_comments.sort(key=lambda c: (c.created_at, c.comment_id))

    actions_read = [_to_action_read(a) for a in retro.actions] if retro is not None else []
    return TaskRetrospectiveBoardRead(
        task_id=task.id,
        task_title=task.title,
        retrospective=_to_retrospective_read(retro) if retro is not None else None,
        kpt_comments=kpt_comments,
        actions=actions_read,
    )


def toggle_retrospective_comment_check(
    db: Session, retrospective_id: int, payload: RetrospectiveCommentCheckToggle
) -> RetrospectiveCommentCheckRead:
    _ensure_retrospective_exists(db, retrospective_id)

    # Verify target comment exists
    if payload.comment_type == CommentSourceType.TASK_COMMENT:
        if db.get(TaskComment, payload.comment_id) is None:
            raise AppError(
                status_code=404,
                code="COMMENT_NOT_FOUND",
                message="指定されたタスクコメントが見つかりません。",
                details={"comment_id": payload.comment_id},
            )
    else:
        if db.get(WorkItemComment, payload.comment_id) is None:
            raise AppError(
                status_code=404,
                code="COMMENT_NOT_FOUND",
                message="指定された作業項目コメントが見つかりません。",
                details={"comment_id": payload.comment_id},
            )

    existing = db.scalars(
        select(RetrospectiveCommentCheck).where(
            RetrospectiveCommentCheck.retrospective_id == retrospective_id,
            RetrospectiveCommentCheck.comment_type == payload.comment_type.value,
            RetrospectiveCommentCheck.comment_id == payload.comment_id,
        )
    ).first()

    if payload.checked:
        if existing is None:
            db.add(
                RetrospectiveCommentCheck(
                    retrospective_id=retrospective_id,
                    comment_type=payload.comment_type.value,
                    comment_id=payload.comment_id,
                )
            )
            db.commit()
    else:
        if existing is not None:
            db.delete(existing)
            db.commit()

    return RetrospectiveCommentCheckRead(
        retrospective_id=retrospective_id,
        comment_type=payload.comment_type,
        comment_id=payload.comment_id,
        checked=payload.checked,
    )


# ---------------------------------------------------------------------------
# Retrospective Actions & Candidates
# ---------------------------------------------------------------------------
def create_retrospective_action(
    db: Session, retrospective_id: int, payload: RetrospectiveActionCreate
) -> RetrospectiveActionRead:
    _ensure_retrospective_exists(db, retrospective_id)
    action = RetrospectiveAction(
        retrospective_id=retrospective_id,
        title=payload.title.strip(),
        description=payload.description,
    )
    action.targets = payload.targets
    db.add(action)
    db.commit()
    return _to_action_read(_ensure_action_exists(db, action.id))


def update_retrospective_action(
    db: Session, action_id: int, payload: RetrospectiveActionUpdate
) -> RetrospectiveActionRead:
    action = _ensure_action_exists(db, action_id)
    data = payload.model_dump(exclude_unset=True)
    if "title" in data and data["title"] is not None:
        action.title = data["title"].strip()
    if "description" in data and data["description"] is not None:
        action.description = data["description"]
    if "targets" in data and data["targets"] is not None:
        action.targets = payload.targets
    db.commit()
    return _to_action_read(_ensure_action_exists(db, action.id))


def update_retrospective_action_flags(
    db: Session, action_id: int, payload: RetrospectiveActionFlagsUpdate
) -> RetrospectiveActionRead:
    action = _ensure_action_exists(db, action_id)
    data = payload.model_dump(exclude_unset=True)
    if "lesson_registered" in data and data["lesson_registered"] is not None:
        action.lesson_registered = bool(data["lesson_registered"])
    if "risk_registered" in data and data["risk_registered"] is not None:
        action.risk_registered = bool(data["risk_registered"])
    if "checklist_registered" in data and data["checklist_registered"] is not None:
        action.checklist_registered = bool(data["checklist_registered"])
    if "note_reflected" in data and data["note_reflected"] is not None:
        action.note_reflected = bool(data["note_reflected"])
    if "is_completed" in data and data["is_completed"] is not None:
        action.is_completed = bool(data["is_completed"])
    db.commit()
    return _to_action_read(_ensure_action_exists(db, action.id))


def delete_retrospective_action(db: Session, action_id: int) -> None:
    action = _ensure_action_exists(db, action_id)
    db.delete(action)
    db.commit()


def list_action_candidates(
    db: Session,
    target: ActionTarget,
    include_completed: bool = False,
) -> list[RetrospectiveActionRead]:
    stmt = (
        select(RetrospectiveAction)
        .options(selectinload(RetrospectiveAction.retrospective).selectinload(Retrospective.task))
        .order_by(RetrospectiveAction.updated_at.desc(), RetrospectiveAction.id.desc())
    )
    rows = db.scalars(stmt).all()
    results: list[RetrospectiveActionRead] = []
    for action in rows:
        if target not in action.targets:
            continue
        if not include_completed:
            if target == ActionTarget.LESSON and action.lesson_registered:
                continue
            if target == ActionTarget.RISK and action.risk_registered:
                continue
            if target == ActionTarget.CHECKLIST and action.checklist_registered:
                continue
            if target == ActionTarget.KNOWLEDGE and action.note_reflected:
                continue
        results.append(_to_action_read(action))
    return results


# ---------------------------------------------------------------------------
# Lessons Learned
# ---------------------------------------------------------------------------
def _to_lesson_read(item: LessonLearned) -> LessonLearnedRead:
    return LessonLearnedRead(
        id=item.id,
        task_id=item.task_id,
        task_title=item.task.title if item.task else None,
        retrospective_id=item.retrospective_id,
        retrospective_title=item.retrospective.title if item.retrospective else None,
        title=item.title,
        category=LessonCategory(item.category),
        lesson_type=LessonType(item.lesson_type),
        situation=item.situation,
        root_cause=item.root_cause,
        countermeasure=item.countermeasure,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def list_lessons(
    db: Session,
    task_id: int | None = None,
    retrospective_id: int | None = None,
    lesson_type: LessonType | None = None,
    category: LessonCategory | None = None,
    q: str | None = None,
) -> list[LessonLearnedRead]:
    stmt = (
        select(LessonLearned)
        .options(selectinload(LessonLearned.task), selectinload(LessonLearned.retrospective))
        .order_by(LessonLearned.updated_at.desc(), LessonLearned.id.desc())
    )
    if task_id is not None:
        stmt = stmt.where(LessonLearned.task_id == task_id)
    if retrospective_id is not None:
        stmt = stmt.where(LessonLearned.retrospective_id == retrospective_id)
    if lesson_type is not None:
        stmt = stmt.where(LessonLearned.lesson_type == lesson_type.value)
    if category is not None:
        stmt = stmt.where(LessonLearned.category == category.value)

    rows = db.scalars(stmt).all()
    return [
        _to_lesson_read(item)
        for item in rows
        if _matches_query(
            q,
            item.title,
            item.situation,
            item.root_cause,
            item.countermeasure,
            item.task.title if item.task else None,
        )
    ]


def get_lesson(db: Session, lesson_id: int) -> LessonLearnedRead:
    stmt = (
        select(LessonLearned)
        .options(selectinload(LessonLearned.task), selectinload(LessonLearned.retrospective))
        .where(LessonLearned.id == lesson_id)
    )
    item = db.scalars(stmt).first()
    if item is None:
        raise AppError(
            status_code=404,
            code="LESSON_NOT_FOUND",
            message="指定された教訓が見つかりません。",
            details={"lesson_id": lesson_id},
        )
    return _to_lesson_read(item)


def create_lesson(db: Session, payload: LessonLearnedCreate) -> LessonLearnedRead:
    source_action: RetrospectiveAction | None = None
    if payload.source_action_id is not None:
        source_action = _ensure_action_exists(db, payload.source_action_id)

    task_id = payload.task_id
    retrospective_id = payload.retrospective_id
    if source_action is not None:
        if retrospective_id is None:
            retrospective_id = source_action.retrospective_id
        if task_id is None and source_action.retrospective is not None:
            task_id = source_action.retrospective.task_id

    if task_id is not None:
        _ensure_task_exists(db, task_id)
    if retrospective_id is not None:
        _ensure_retrospective_exists(db, retrospective_id)

    item = LessonLearned(
        task_id=task_id,
        retrospective_id=retrospective_id,
        title=payload.title.strip(),
        category=payload.category.value,
        lesson_type=payload.lesson_type.value,
        situation=payload.situation,
        root_cause=payload.root_cause,
        countermeasure=payload.countermeasure,
    )
    db.add(item)
    db.flush()
    if source_action is not None:
        source_action.lesson_registered = True
        source_action.lesson_id = item.id
    db.commit()
    return get_lesson(db, item.id)


def update_lesson(
    db: Session, lesson_id: int, payload: LessonLearnedUpdate
) -> LessonLearnedRead:
    item = db.get(LessonLearned, lesson_id)
    if item is None:
        raise AppError(
            status_code=404,
            code="LESSON_NOT_FOUND",
            message="指定された教訓が見つかりません。",
            details={"lesson_id": lesson_id},
        )
    data = payload.model_dump(exclude_unset=True)
    if "task_id" in data:
        if data["task_id"] is not None:
            _ensure_task_exists(db, data["task_id"])
        item.task_id = data["task_id"]
    if "retrospective_id" in data:
        if data["retrospective_id"] is not None:
            _ensure_retrospective_exists(db, data["retrospective_id"])
        item.retrospective_id = data["retrospective_id"]
    if "title" in data and data["title"] is not None:
        item.title = data["title"].strip()
    if "category" in data and data["category"] is not None:
        item.category = LessonCategory(data["category"]).value
    if "lesson_type" in data and data["lesson_type"] is not None:
        item.lesson_type = LessonType(data["lesson_type"]).value
    if "situation" in data and data["situation"] is not None:
        item.situation = data["situation"]
    if "root_cause" in data and data["root_cause"] is not None:
        item.root_cause = data["root_cause"]
    if "countermeasure" in data and data["countermeasure"] is not None:
        item.countermeasure = data["countermeasure"]

    db.commit()
    return get_lesson(db, item.id)


def delete_lesson(db: Session, lesson_id: int) -> None:
    item = db.get(LessonLearned, lesson_id)
    if item is None:
        raise AppError(
            status_code=404,
            code="LESSON_NOT_FOUND",
            message="指定された教訓が見つかりません。",
            details={"lesson_id": lesson_id},
        )
    db.delete(item)
    db.commit()


# ---------------------------------------------------------------------------
# Risks
# ---------------------------------------------------------------------------
def _to_risk_read(item: Risk) -> RiskRead:
    return RiskRead(
        id=item.id,
        task_id=item.task_id,
        task_title=item.task.title if item.task else None,
        title=item.title,
        description=item.description,
        probability=RiskLevel(item.probability),
        impact=RiskLevel(item.impact),
        status=RiskStatus(item.status),
        mitigation_plan=item.mitigation_plan,
        contingency_plan=item.contingency_plan,
        due_date=item.due_date,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def list_risks(
    db: Session,
    task_id: int | None = None,
    status: RiskStatus | None = None,
    probability: RiskLevel | None = None,
    impact: RiskLevel | None = None,
    q: str | None = None,
) -> list[RiskRead]:
    stmt = (
        select(Risk)
        .options(selectinload(Risk.task))
        .order_by(Risk.updated_at.desc(), Risk.id.desc())
    )
    if task_id is not None:
        stmt = stmt.where(Risk.task_id == task_id)
    if status is not None:
        stmt = stmt.where(Risk.status == status.value)
    if probability is not None:
        stmt = stmt.where(Risk.probability == probability.value)
    if impact is not None:
        stmt = stmt.where(Risk.impact == impact.value)

    rows = db.scalars(stmt).all()
    return [
        _to_risk_read(item)
        for item in rows
        if _matches_query(
            q,
            item.title,
            item.description,
            item.mitigation_plan,
            item.contingency_plan,
            item.task.title if item.task else None,
        )
    ]


def get_risk(db: Session, risk_id: int) -> RiskRead:
    stmt = select(Risk).options(selectinload(Risk.task)).where(Risk.id == risk_id)
    item = db.scalars(stmt).first()
    if item is None:
        raise AppError(
            status_code=404,
            code="RISK_NOT_FOUND",
            message="指定されたリスクが見つかりません。",
            details={"risk_id": risk_id},
        )
    return _to_risk_read(item)


def create_risk(db: Session, payload: RiskCreate) -> RiskRead:
    source_action: RetrospectiveAction | None = None
    if payload.source_action_id is not None:
        source_action = _ensure_action_exists(db, payload.source_action_id)

    task_id = payload.task_id
    if task_id is None and source_action is not None and source_action.retrospective is not None:
        task_id = source_action.retrospective.task_id

    if task_id is not None:
        _ensure_task_exists(db, task_id)

    item = Risk(
        task_id=task_id,
        title=payload.title.strip(),
        description=payload.description,
        probability=payload.probability.value,
        impact=payload.impact.value,
        status=payload.status.value,
        mitigation_plan=payload.mitigation_plan,
        contingency_plan=payload.contingency_plan,
        due_date=payload.due_date,
    )
    db.add(item)
    db.flush()
    if source_action is not None:
        source_action.risk_registered = True
        source_action.risk_id = item.id
    db.commit()
    return get_risk(db, item.id)


def update_risk(db: Session, risk_id: int, payload: RiskUpdate) -> RiskRead:
    item = db.get(Risk, risk_id)
    if item is None:
        raise AppError(
            status_code=404,
            code="RISK_NOT_FOUND",
            message="指定されたリスクが見つかりません。",
            details={"risk_id": risk_id},
        )
    data = payload.model_dump(exclude_unset=True)
    if "task_id" in data:
        if data["task_id"] is not None:
            _ensure_task_exists(db, data["task_id"])
        item.task_id = data["task_id"]
    if "title" in data and data["title"] is not None:
        item.title = data["title"].strip()
    if "description" in data and data["description"] is not None:
        item.description = data["description"]
    if "probability" in data and data["probability"] is not None:
        item.probability = RiskLevel(data["probability"]).value
    if "impact" in data and data["impact"] is not None:
        item.impact = RiskLevel(data["impact"]).value
    if "status" in data and data["status"] is not None:
        item.status = RiskStatus(data["status"]).value
    if "mitigation_plan" in data and data["mitigation_plan"] is not None:
        item.mitigation_plan = data["mitigation_plan"]
    if "contingency_plan" in data and data["contingency_plan"] is not None:
        item.contingency_plan = data["contingency_plan"]
    if "due_date" in data:
        item.due_date = data["due_date"]

    db.commit()
    return get_risk(db, item.id)


def delete_risk(db: Session, risk_id: int) -> None:
    item = db.get(Risk, risk_id)
    if item is None:
        raise AppError(
            status_code=404,
            code="RISK_NOT_FOUND",
            message="指定されたリスクが見つかりません。",
            details={"risk_id": risk_id},
        )
    db.delete(item)
    db.commit()


# ---------------------------------------------------------------------------
# Checklists (Phase-based)
# ---------------------------------------------------------------------------
def _to_checklist_read(item: ChecklistItem) -> ChecklistItemRead:
    return ChecklistItemRead(
        id=item.id,
        phase=ChecklistPhase(item.phase),
        title=item.title,
        description=item.description,
        task_id=item.task_id,
        task_title=item.task.title if item.task else None,
        retrospective_id=item.retrospective_id,
        retrospective_title=item.retrospective.title if item.retrospective else None,
        sort_order=item.sort_order,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def list_checklist_items(
    db: Session,
    phase: ChecklistPhase | None = None,
    task_id: int | None = None,
    retrospective_id: int | None = None,
    q: str | None = None,
) -> list[ChecklistItemRead]:
    stmt = select(ChecklistItem).options(
        selectinload(ChecklistItem.task), selectinload(ChecklistItem.retrospective)
    )
    if phase is not None:
        stmt = stmt.where(ChecklistItem.phase == phase.value)
    if task_id is not None:
        stmt = stmt.where(ChecklistItem.task_id == task_id)
    if retrospective_id is not None:
        stmt = stmt.where(ChecklistItem.retrospective_id == retrospective_id)

    rows = db.scalars(stmt).all()
    filtered = [
        item
        for item in rows
        if _matches_query(
            q,
            item.title,
            item.description,
            item.task.title if item.task else None,
        )
    ]
    filtered.sort(
        key=lambda i: (CHECKLIST_PHASE_ORDER.get(i.phase, 99), i.sort_order, i.id)
    )
    return [_to_checklist_read(item) for item in filtered]


def get_checklist_item(db: Session, item_id: int) -> ChecklistItemRead:
    stmt = (
        select(ChecklistItem)
        .options(selectinload(ChecklistItem.task), selectinload(ChecklistItem.retrospective))
        .where(ChecklistItem.id == item_id)
    )
    item = db.scalars(stmt).first()
    if item is None:
        raise AppError(
            status_code=404,
            code="CHECKLIST_ITEM_NOT_FOUND",
            message="指定されたチェックリスト項目が見つかりません。",
            details={"checklist_item_id": item_id},
        )
    return _to_checklist_read(item)


def create_checklist_item(
    db: Session, payload: ChecklistItemCreate
) -> ChecklistItemRead:
    source_action: RetrospectiveAction | None = None
    if payload.source_action_id is not None:
        source_action = _ensure_action_exists(db, payload.source_action_id)

    task_id = payload.task_id
    retrospective_id = payload.retrospective_id
    if source_action is not None:
        if retrospective_id is None:
            retrospective_id = source_action.retrospective_id
        if task_id is None and source_action.retrospective is not None:
            task_id = source_action.retrospective.task_id

    if task_id is not None:
        _ensure_task_exists(db, task_id)
    if retrospective_id is not None:
        _ensure_retrospective_exists(db, retrospective_id)

    item = ChecklistItem(
        phase=payload.phase.value,
        title=payload.title.strip(),
        description=payload.description,
        task_id=task_id,
        retrospective_id=retrospective_id,
        sort_order=payload.sort_order,
    )
    db.add(item)
    db.flush()
    if source_action is not None:
        source_action.checklist_registered = True
        source_action.checklist_item_id = item.id
    db.commit()
    return get_checklist_item(db, item.id)


def update_checklist_item(
    db: Session, item_id: int, payload: ChecklistItemUpdate
) -> ChecklistItemRead:
    item = db.get(ChecklistItem, item_id)
    if item is None:
        raise AppError(
            status_code=404,
            code="CHECKLIST_ITEM_NOT_FOUND",
            message="指定されたチェックリスト項目が見つかりません。",
            details={"checklist_item_id": item_id},
        )
    data = payload.model_dump(exclude_unset=True)
    if "phase" in data and data["phase"] is not None:
        item.phase = ChecklistPhase(data["phase"]).value
    if "title" in data and data["title"] is not None:
        item.title = data["title"].strip()
    if "description" in data and data["description"] is not None:
        item.description = data["description"]
    if "task_id" in data:
        if data["task_id"] is not None:
            _ensure_task_exists(db, data["task_id"])
        item.task_id = data["task_id"]
    if "retrospective_id" in data:
        if data["retrospective_id"] is not None:
            _ensure_retrospective_exists(db, data["retrospective_id"])
        item.retrospective_id = data["retrospective_id"]
    if "sort_order" in data and data["sort_order"] is not None:
        item.sort_order = int(data["sort_order"])

    db.commit()
    return get_checklist_item(db, item.id)


def delete_checklist_item(db: Session, item_id: int) -> None:
    item = db.get(ChecklistItem, item_id)
    if item is None:
        raise AppError(
            status_code=404,
            code="CHECKLIST_ITEM_NOT_FOUND",
            message="指定されたチェックリスト項目が見つかりません。",
            details={"checklist_item_id": item_id},
        )
    db.delete(item)
    db.commit()
