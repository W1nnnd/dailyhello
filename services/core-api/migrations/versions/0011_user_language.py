"""users.language: the language a person reads, English or Simplified Chinese

Every existing account reads English, as before. Downgrade drops the column and its check.

Revision ID: 0011
Revises: 0010
"""
import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("language", sa.String(length=8), server_default=sa.text("'en'"), nullable=False))
    op.create_check_constraint("ck_users_language", "users", "language IN ('en', 'zh')")


def downgrade() -> None:
    op.drop_constraint("ck_users_language", "users", type_="check")
    op.drop_column("users", "language")
