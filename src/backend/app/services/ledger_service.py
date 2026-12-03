from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.exceptions import AppError
from app.models.ledger import (
    LessonCategory,
    LessonLearned,
    LessonType,
    Retrospective,
    RetrospectiveFramework,
    RetrospectiveTemplate,
    Risk,
    RiskLevel,
    RiskStatus,
)
from app.models.task import Task
from app.schemas.ledger import (
    LessonLearnedCreate,
    LessonLearnedRead,
    LessonLearnedUpdate,
    RetrospectiveCreate,
    RetrospectiveRead,
    RetrospectiveTemplateCreate,
    RetrospectiveTemplateUpdate,
    RetrospectiveUpdate,
    RiskCreate,
    RiskRead,
    RiskUpdate,
)

DEFAULT_TEMPLATES: list[dict[str, object]] = [
    {
        "name": "KPT 標準テンプレート",
        "framework": RetrospectiveFramework.KPT,
        "is_default": True,
        "content": (
            "## Keep（良かったこと・続けたいこと）\n"
            "- \n\n"
            "## Problem（課題・うまくいかなかったこと）\n"
            "- \n\n"
            "## Try（次に試したいこと・改善案）\n"
            "- \n"
        ),
    },
    {
        "name": "KPTA 標準テンプレート",
        "framework": RetrospectiveFramework.KPTA,
        "is_default": False,
        "content": (
            "## Keep（良かったこと・続けたいこと）\n"
            "- \n\n"
            "## Problem（課題・うまくいかなかったこと）\n"
            "- \n\n"
            "## Try（次に試したいこと・改善アイデア）\n"
            "- \n\n"
            "## Action（具体的な実行項目・担当・期限）\n"
            "- [ ] \n"
        ),
    },
]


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


def _ensure_template_exists(db: Session, template_id: int) -> RetrospectiveTemplate:
    tpl = db.get(RetrospectiveTemplate, template_id)
    if tpl is None:
        raise AppError(
            status_code=404,
            code="TEMPLATE_NOT_FOUND",
            message="指定された振り返りひな形が見つかりません。",
            details={"template_id": template_id},
        )
    return tpl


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


def _matches_query(q: str | None, *fields: str | None) -> bool:
    if not q or not q.strip():
        return True
    tokens = [t.casefold() for t in q.replace("\u3000", " ").split() if t]
    if not tokens:
        return True
    haystack = "\n".join(f or "" for f in fields).casefold()
    return all(tok in haystack for tok in tokens)


# ---------------------------------------------------------------------------
# Retrospective Templates
# ---------------------------------------------------------------------------
def list_retrospective_templates(db: Session) -> list[RetrospectiveTemplate]:
    return list(
        db.scalars(
            select(RetrospectiveTemplate).order_by(
                RetrospectiveTemplate.is_default.desc(),
                RetrospectiveTemplate.id.asc(),
            )
        ).all()
    )


def create_retrospective_template(
    db: Session, payload: RetrospectiveTemplateCreate
) -> RetrospectiveTemplate:
    if payload.is_default:
        _clear_default_templates(db)
    tpl = RetrospectiveTemplate(
        name=payload.name.strip(),
        framework=payload.framework.value,
        content=payload.content,
        is_default=payload.is_default,
    )
    db.add(tpl)
    db.commit()
    db.refresh(tpl)
    return tpl


def seed_default_templates(db: Session) -> list[RetrospectiveTemplate]:
    existing_names = {
        t.name for t in db.scalars(select(RetrospectiveTemplate)).all()
    }
    has_default = any(
        t.is_default for t in db.scalars(select(RetrospectiveTemplate)).all()
    )
    for item in DEFAULT_TEMPLATES:
        name = str(item["name"])
        if name in existing_names:
            continue
        framework = item["framework"]
        assert isinstance(framework, RetrospectiveFramework)
        is_default = bool(item["is_default"]) and not has_default
        if is_default:
            has_default = True
        db.add(
            RetrospectiveTemplate(
                name=name,
                framework=framework.value,
                content=str(item["content"]),
                is_default=is_default,
            )
        )
    db.commit()
    return list_retrospective_templates(db)


def update_retrospective_template(
    db: Session, template_id: int, payload: RetrospectiveTemplateUpdate
) -> RetrospectiveTemplate:
    tpl = _ensure_template_exists(db, template_id)
    data = payload.model_dump(exclude_unset=True)
    if data.get("is_default") is True:
        _clear_default_templates(db, exclude_id=template_id)
    if "name" in data and data["name"] is not None:
        tpl.name = data["name"].strip()
    if "framework" in data and data["framework"] is not None:
        tpl.framework = RetrospectiveFramework(data["framework"]).value
    if "content" in data and data["content"] is not None:
        tpl.content = data["content"]
    if "is_default" in data and data["is_default"] is not None:
        tpl.is_default = bool(data["is_default"])
    db.commit()
    db.refresh(tpl)
    return tpl


def delete_retrospective_template(db: Session, template_id: int) -> None:
    tpl = _ensure_template_exists(db, template_id)
    db.delete(tpl)
    db.commit()


def _clear_default_templates(db: Session, exclude_id: int | None = None) -> None:
    stmt = select(RetrospectiveTemplate).where(RetrospectiveTemplate.is_default.is_(True))
    if exclude_id is not None:
        stmt = stmt.where(RetrospectiveTemplate.id != exclude_id)
    for existing in db.scalars(stmt).all():
        existing.is_default = False


# ---------------------------------------------------------------------------
# Retrospectives
# ---------------------------------------------------------------------------
def _to_retrospective_read(r: Retrospective) -> RetrospectiveRead:
    return RetrospectiveRead(
        id=r.id,
        task_id=r.task_id,
        task_title=r.task.title if r.task else None,
        template_id=r.template_id,
        template_name=r.template.name if r.template else None,
        title=r.title,
        framework=RetrospectiveFramework(r.framework),
        content=r.content,
        retrospective_date=r.retrospective_date,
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
        .options(selectinload(Retrospective.task), selectinload(Retrospective.template))
        .order_by(Retrospective.updated_at.desc(), Retrospective.id.desc())
    )
    if task_id is not None:
        stmt = stmt.where(Retrospective.task_id == task_id)
    if framework is not None:
        stmt = stmt.where(Retrospective.framework == framework.value)

    rows = db.scalars(stmt).all()
    return [
        _to_retrospective_read(r)
        for r in rows
        if _matches_query(q, r.title, r.content, r.task.title if r.task else None)
    ]


def get_retrospective(db: Session, retrospective_id: int) -> RetrospectiveRead:
    stmt = (
        select(Retrospective)
        .options(selectinload(Retrospective.task), selectinload(Retrospective.template))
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

    template: RetrospectiveTemplate | None = None
    if payload.template_id is not None:
        template = _ensure_template_exists(db, payload.template_id)

    framework = payload.framework
    if framework is None:
        framework = (
            RetrospectiveFramework(template.framework)
            if template is not None
            else RetrospectiveFramework.KPT
        )

    content = payload.content
    if content is None or (content == "" and template is not None):
        content = template.content if template is not None else ""

    retro = Retrospective(
        task_id=payload.task_id,
        template_id=payload.template_id,
        title=payload.title.strip(),
        framework=framework.value,
        content=content,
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
        if data["task_id"] is not None:
            _ensure_task_exists(db, data["task_id"])
        retro.task_id = data["task_id"]
    if "template_id" in data:
        if data["template_id"] is not None:
            _ensure_template_exists(db, data["template_id"])
        retro.template_id = data["template_id"]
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
    if payload.task_id is not None:
        _ensure_task_exists(db, payload.task_id)
    if payload.retrospective_id is not None:
        _ensure_retrospective_exists(db, payload.retrospective_id)

    item = LessonLearned(
        task_id=payload.task_id,
        retrospective_id=payload.retrospective_id,
        title=payload.title.strip(),
        category=payload.category.value,
        lesson_type=payload.lesson_type.value,
        situation=payload.situation,
        root_cause=payload.root_cause,
        countermeasure=payload.countermeasure,
    )
    db.add(item)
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
    if payload.task_id is not None:
        _ensure_task_exists(db, payload.task_id)

    item = Risk(
        task_id=payload.task_id,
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
