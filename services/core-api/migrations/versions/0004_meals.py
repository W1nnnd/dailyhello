"""meal orders

Revision ID: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "meal_orders",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("senior_id", sa.Integer(), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("meal", sa.String(length=8), nullable=False),
        sa.Column("centre_id", sa.String(length=64), nullable=False),
        sa.Column("centre_name", sa.String(length=160), nullable=False),
        sa.Column("stall_name", sa.String(length=160), nullable=False),
        sa.Column("dish_id", sa.String(length=64), nullable=False),
        sa.Column("dish_name", sa.String(length=160), nullable=False),
        sa.Column("price_cents", sa.Integer(), nullable=False),
        sa.Column("tags", postgresql.ARRAY(sa.String()), server_default=sa.text("'{}'"), nullable=False),
        sa.Column("status", sa.String(length=16), server_default=sa.text("'placed'"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("meal IN ('lunch', 'dinner')", name="ck_meal_orders_meal"),
        sa.CheckConstraint("status IN ('placed', 'cancelled', 'delivered', 'failed')", name="ck_meal_orders_status"),
        sa.CheckConstraint("price_cents >= 0", name="ck_meal_orders_price"),
        sa.ForeignKeyConstraint(["senior_id"], ["seniors.user_id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_meal_orders_senior_id", "meal_orders", ["senior_id"])
    op.create_index("uq_meal_orders_live", "meal_orders", ["senior_id", "day", "meal"], unique=True,
                    postgresql_where=sa.text("status <> 'cancelled'"))
    op.create_foreign_key("tasks_meal_order_id_fkey", "tasks", "meal_orders", ["meal_order_id"], ["id"])


def downgrade() -> None:
    op.drop_constraint("tasks_meal_order_id_fkey", "tasks", type_="foreignkey")
    op.drop_table("meal_orders")
