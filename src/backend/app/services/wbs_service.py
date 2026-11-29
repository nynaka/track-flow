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
    work_item_count: int


def _parse_date(value: date | str | None) -> date | None:
    if value is None:
        return None
    if isinstance(value, date):
        return value
    return date.fromisoformat(value)


def get_wbs_aggregates(db: Session) -> dict[int, TaskWbsAggregate]:
    """Compute recursive MIN/MAX planned & actual dates per task in a single CTE query."""
    sql = text(
        """
        WITH RECURSIVE task_tree(root_id, descendant_id) AS (
            SELECT id, id FROM tasks
            UNION ALL
            SELECT tt.root_id, t.id
            FROM tasks t
            JOIN task_tree tt ON t.parent_id = tt.descendant_id
        ),
        direct_counts AS (
            SELECT task_id, COUNT(*) AS cnt
            FROM work_items
            GROUP BY task_id
        )
        SELECT
            tt.root_id AS task_id,
            MIN(wi.planned_start_date) AS planned_start_date,
            MAX(wi.planned_end_date) AS planned_end_date,
            MIN(wi.actual_start_date) AS actual_start_date,
            MAX(wi.actual_end_date) AS actual_end_date,
            COALESCE(dc.cnt, 0) AS work_item_count
        FROM task_tree tt
        LEFT JOIN work_items wi ON wi.task_id = tt.descendant_id
        LEFT JOIN direct_counts dc ON dc.task_id = tt.root_id
        GROUP BY tt.root_id, dc.cnt
        """
    )
    rows = db.execute(sql).mappings().all()
    result: dict[int, TaskWbsAggregate] = {}
    for row in rows:
        result[int(row["task_id"])] = TaskWbsAggregate(
            planned_start_date=_parse_date(row["planned_start_date"]),
            planned_end_date=_parse_date(row["planned_end_date"]),
            actual_start_date=_parse_date(row["actual_start_date"]),
            actual_end_date=_parse_date(row["actual_end_date"]),
            work_item_count=int(row["work_item_count"]),
        )
    return result
