"""follow_ups: a call-back when a volunteer could not see the senior, or found them unwell, with their words

Revision ID: 0008
Revises: 0007
"""
import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("ck_follow_ups_reason", "follow_ups", type_="check")
    op.create_check_constraint("ck_follow_ups_reason", "follow_ups", "reason IN ('mood_not_good', 'volunteer_concern')")
    op.add_column("follow_ups", sa.Column("detail", sa.Text(), nullable=True))


def downgrade() -> None:
    op.execute("DELETE FROM follow_ups WHERE reason = 'volunteer_concern'")
    op.drop_column("follow_ups", "detail")
    op.drop_constraint("ck_follow_ups_reason", "follow_ups", type_="check")
    op.create_check_constraint("ck_follow_ups_reason", "follow_ups", "reason IN ('mood_not_good')")
