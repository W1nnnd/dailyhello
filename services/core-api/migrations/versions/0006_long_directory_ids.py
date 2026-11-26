"""meal_orders keeps the directory's ids, which reach 78 characters

Revision ID: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("meal_orders", "centre_id", type_=sa.String(length=128), existing_nullable=False)
    op.alter_column("meal_orders", "dish_id", type_=sa.String(length=128), existing_nullable=False)


def downgrade() -> None:
    op.alter_column("meal_orders", "dish_id", type_=sa.String(length=64), existing_nullable=False)
    op.alter_column("meal_orders", "centre_id", type_=sa.String(length=64), existing_nullable=False)
