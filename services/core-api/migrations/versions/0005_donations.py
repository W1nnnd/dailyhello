"""donations, stock, item requests

Revision ID: 0005
Revises: 0004
"""
import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

# code, name, monthly limit, is_food, is_appliance
CATEGORIES = [
    ("rice", "Rice (5 kg bag)", 1, True, False),
    ("oil", "Cooking oil (2 L)", 1, True, False),
    ("canned", "Canned food (can)", 6, True, False),
    ("milk_powder", "Milk powder (tin)", 1, True, False),
    ("adult_diapers", "Adult diapers (pack)", 2, False, False),
    ("wet_wipes", "Wet wipes (pack)", 4, False, False),
    ("fan", "Fan", 1, False, True),
    ("kettle", "Electric kettle", 1, False, True),
]


def upgrade() -> None:
    categories = op.create_table(
        "item_categories",
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("monthly_limit", sa.Integer(), nullable=False),
        sa.Column("is_food", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("is_appliance", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.PrimaryKeyConstraint("code"),
    )
    op.bulk_insert(categories, [dict(code=c, name=n, monthly_limit=m, is_food=f, is_appliance=a)
                                for c, n, m, f, a in CATEGORIES])

    op.create_table(
        "pledges",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("centre_id", sa.Integer(), nullable=False),
        sa.Column("donor_id", sa.Integer(), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("qty", sa.Integer(), nullable=False),
        sa.Column("expiry_date", sa.Date(), nullable=True),
        sa.Column("condition", sa.String(length=8), nullable=False),
        sa.Column("drop_off_date", sa.Date(), nullable=False),
        sa.Column("status", sa.String(length=16), server_default=sa.text("'pledged'"), nullable=False),
        sa.Column("received_qty", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("condition IN ('new', 'used')", name="ck_pledges_condition"),
        sa.CheckConstraint("status IN ('pledged', 'received', 'void')", name="ck_pledges_status"),
        sa.CheckConstraint("qty >= 1", name="ck_pledges_qty"),
        sa.ForeignKeyConstraint(["centre_id"], ["centres.id"]),
        sa.ForeignKeyConstraint(["donor_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["category"], ["item_categories.code"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_pledges_centre_id", "pledges", ["centre_id"])
    op.create_index("ix_pledges_donor_id", "pledges", ["donor_id"])

    op.create_table(
        "stock_lots",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("centre_id", sa.Integer(), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("pledge_id", sa.Integer(), nullable=False),
        sa.Column("qty_received", sa.Integer(), nullable=False),
        sa.Column("qty_remaining", sa.Integer(), nullable=False),
        sa.Column("expiry_date", sa.Date(), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("written_off_qty", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("write_off_reason", sa.Text(), nullable=True),
        sa.CheckConstraint("qty_remaining >= 0", name="ck_stock_lots_remaining"),
        sa.CheckConstraint("written_off_qty >= 0", name="ck_stock_lots_written_off"),
        sa.ForeignKeyConstraint(["centre_id"], ["centres.id"]),
        sa.ForeignKeyConstraint(["category"], ["item_categories.code"]),
        sa.ForeignKeyConstraint(["pledge_id"], ["pledges.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_stock_lots_centre_id", "stock_lots", ["centre_id"])
    op.create_index("ix_stock_lots_pledge_id", "stock_lots", ["pledge_id"])

    op.create_table(
        "item_requests",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("centre_id", sa.Integer(), nullable=False),
        sa.Column("senior_id", sa.Integer(), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("qty", sa.Integer(), nullable=False),
        sa.Column("delivery", sa.String(length=8), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("allocated_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("delivery IN ('deliver', 'collect')", name="ck_item_requests_delivery"),
        sa.CheckConstraint("status IN ('queued', 'allocated', 'delivered', 'collected', 'cancelled')",
                           name="ck_item_requests_status"),
        sa.CheckConstraint("qty >= 1", name="ck_item_requests_qty"),
        sa.ForeignKeyConstraint(["centre_id"], ["centres.id"]),
        sa.ForeignKeyConstraint(["senior_id"], ["seniors.user_id"]),
        sa.ForeignKeyConstraint(["category"], ["item_categories.code"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_item_requests_centre_id", "item_requests", ["centre_id"])
    op.create_index("ix_item_requests_senior_id", "item_requests", ["senior_id"])

    op.create_table(
        "allocations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("request_id", sa.Integer(), nullable=False),
        sa.Column("lot_id", sa.Integer(), nullable=False),
        sa.Column("qty", sa.Integer(), nullable=False),
        sa.CheckConstraint("qty >= 1", name="ck_allocations_qty"),
        sa.ForeignKeyConstraint(["request_id"], ["item_requests.id"]),
        sa.ForeignKeyConstraint(["lot_id"], ["stock_lots.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_allocations_request_id", "allocations", ["request_id"])
    op.create_index("ix_allocations_lot_id", "allocations", ["lot_id"])

    op.create_foreign_key("tasks_item_request_id_fkey", "tasks", "item_requests", ["item_request_id"], ["id"])


def downgrade() -> None:
    op.drop_constraint("tasks_item_request_id_fkey", "tasks", type_="foreignkey")
    op.drop_table("allocations")
    op.drop_table("item_requests")
    op.drop_table("stock_lots")
    op.drop_table("pledges")
    op.drop_table("item_categories")
