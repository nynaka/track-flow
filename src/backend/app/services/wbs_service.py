from dataclasses import dataclass
from datetime import date

from sqlalchemy import text
from sqlalchemy.orm import Session


@dataclass
class TaskWbsAggregate:
    planned_start_date: date | None
    planned_end_date: date | None
    actual_start_date: date | None
    actual_end_date: date | None
    progress: int | None
    work_item_count: int


def _parse_date(value: date | str | None) -> date | None:
    if value is None:
        return None
    if isinstance(value, date):
        return value
    return date.fromisoformat(value)


def get_wbs_aggregates(db: Session) -> dict[int, TaskWbsAggregate]:
    """Compute recursive MIN/MAX dates & duration-weighted progress per task in one CTE query."""
    sql = text(
        """
        WITH RECURSIVE task_tree(root_id, descendant_id) AS (
            SELECT id, id FROM tasks
            UNION ALL
            SELECT tt.root_id, t.id
            FROM tasks t
            JOIN task_tree tt ON t.parent_id = tt.descendant_id
        )
        SELECT
            tt.root_id AS task_id,
            wi.id AS work_item_id,
            wi.task_id AS work_item_task_id,
            wi.planned_start_date AS planned_start_date,
            wi.planned_end_date AS planned_end_date,
            wi.actual_start_date AS actual_start_date,
            wi.actual_end_date AS actual_end_date,
            wi.progress AS progress
        FROM task_tree tt
        LEFT JOIN work_items wi ON wi.task_id = tt.descendant_id
        """
    )
    rows = db.execute(sql).mappings().all()

    acc: dict[int, dict[str, object]] = {}
    for row in rows:
        task_id = int(row["task_id"])
        bucket = acc.get(task_id)
        if bucket is None:
            bucket = {
                "p_start": None,
                "p_end": None,
                "a_start": None,
                "a_end": None,
                "direct_count": 0,
                "weighted_progress_sum": 0,
                "total_weight": 0,
            }
            acc[task_id] = bucket

        if row["work_item_id"] is None:
            continue

        if int(row["work_item_task_id"]) == task_id:
            bucket["direct_count"] = int(bucket["direct_count"]) + 1

        p_start = _parse_date(row["planned_start_date"])
        p_end = _parse_date(row["planned_end_date"])
        a_start = _parse_date(row["actual_start_date"])
        a_end = _parse_date(row["actual_end_date"])

        if p_start is not None and (
            bucket["p_start"] is None or p_start < bucket["p_start"]  # type: ignore[operator]
        ):
            bucket["p_start"] = p_start
        if p_end is not None and (
            bucket["p_end"] is None or p_end > bucket["p_end"]  # type: ignore[operator]
        ):
            bucket["p_end"] = p_end
        if a_start is not None and (
            bucket["a_start"] is None or a_start < bucket["a_start"]  # type: ignore[operator]
        ):
            bucket["a_start"] = a_start
        if a_end is not None and (
            bucket["a_end"] is None or a_end > bucket["a_end"]  # type: ignore[operator]
        ):
            bucket["a_end"] = a_end

        weight = (
            max(1, (p_end - p_start).days + 1)
            if p_start is not None and p_end is not None
            else 1
        )
        progress_val = int(row["progress"] or 0)
        bucket["weighted_progress_sum"] = (
            int(bucket["weighted_progress_sum"]) + progress_val * weight
        )
        bucket["total_weight"] = int(bucket["total_weight"]) + weight

    result: dict[int, TaskWbsAggregate] = {}
    for task_id, bucket in acc.items():
        total_weight = int(bucket["total_weight"])
        agg_progress = (
            round(int(bucket["weighted_progress_sum"]) / total_weight)
            if total_weight > 0
            else None
        )
        result[task_id] = TaskWbsAggregate(
            planned_start_date=bucket["p_start"],  # type: ignore[arg-type]
            planned_end_date=bucket["p_end"],  # type: ignore[arg-type]
            actual_start_date=bucket["a_start"],  # type: ignore[arg-type]
            actual_end_date=bucket["a_end"],  # type: ignore[arg-type]
            progress=agg_progress,
            work_item_count=int(bucket["direct_count"]),
        )
    return result
