from logging.config import fileConfig

from alembic import context
from app.core.config import get_settings
from app.core.database import Base, configure_sqlite_connection, ensure_sqlite_parent_dir
from app.models import (  # noqa: F401
    AppSetting,
    ChecklistItem,
    FileFolder,
    LessonLearned,
    Note,
    NoteFolder,
    NoteVersion,
    Retrospective,
    RetrospectiveAction,
    RetrospectiveCommentCheck,
    Risk,
    StoredFile,
    StoredFileVersion,
    Task,
    TaskAttachment,
    TaskComment,
    WorkItem,
    WorkItemAttachment,
    WorkItemComment,
)
from sqlalchemy import engine_from_config, pool, text

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

settings = get_settings()
config.set_main_option("sqlalchemy.url", settings.database_url)

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        render_as_batch=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    ensure_sqlite_parent_dir(settings.database_url)
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    # SQLite batch_alter_table rebuilds tables via DROP TABLE + RENAME.
    # Keeping PRAGMA foreign_keys = ON during DROP TABLE triggers ON DELETE CASCADE
    # and wipes child rows. Disable foreign_keys during migration and run
    # PRAGMA foreign_key_check afterward per SQLite documentation.
    is_sqlite = connectable.url.drivername.startswith("sqlite")
    configure_sqlite_connection(connectable, enable_foreign_keys=not is_sqlite)

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            render_as_batch=True,
        )
        with context.begin_transaction():
            context.run_migrations()

        if is_sqlite:
            connection.exec_driver_sql("PRAGMA foreign_keys = ON;")
            fk_violations = connection.execute(text("PRAGMA foreign_key_check;")).fetchall()
            if fk_violations:
                raise RuntimeError(f"Foreign key violations after migration: {fk_violations}")


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
