"""follow_ups: every volunteer "No" is its own call-back; a mood call-back stays one per senior and day

The unique constraint on (senior_id, day, reason) allowed one volunteer_concern per senior and day, so a second "No"
on the same day was dropped. It is replaced by a partial unique index that covers the mood reason only.

Downgrade: the old constraint cannot hold two rows of one senior, day and reason. The downgrade therefore KEEPS THE
EARLIEST ROW of each senior + day + reason (by created_at, then id) and DELETES the later ones, then restores the
constraint. Deleted rows are later volunteer concerns; their audit entries stay.

Revision ID: 0010
Revises: 0009
"""
import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("uq_follow_ups_senior_day_reason", "follow_ups", type_="unique")
    op.create_index("uq_follow_ups_mood_senior_day", "follow_ups", ["senior_id", "day"], unique=True,
                    postgresql_where=sa.text("reason = 'mood_not_good'"))


def downgrade() -> None:
    op.execute("""
        DELETE FROM follow_ups AS later USING follow_ups AS earlier
        WHERE later.senior_id = earlier.senior_id AND later.day = earlier.day AND later.reason = earlier.reason
          AND (earlier.created_at, earlier.id) < (later.created_at, later.id)
    """)
    op.drop_index("uq_follow_ups_mood_senior_day", table_name="follow_ups")
    op.create_unique_constraint("uq_follow_ups_senior_day_reason", "follow_ups", ["senior_id", "day", "reason"])
