"""meal_orders: the stall and dish names in Chinese, kept with the English ones

Both are nullable: an order made before this has no Chinese name and reads in English. Downgrade drops the columns.

Revision ID: 0012
Revises: 0011
"""
import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("meal_orders", sa.Column("stall_name_zh", sa.String(length=160), nullable=True))
    op.add_column("meal_orders", sa.Column("dish_name_zh", sa.String(length=160), nullable=True))


def downgrade() -> None:
    op.drop_column("meal_orders", "dish_name_zh")
    op.drop_column("meal_orders", "stall_name_zh")
