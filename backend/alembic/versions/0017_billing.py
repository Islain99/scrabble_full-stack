"""paiements Stripe : prix des niveaux, packs de crédits, achats, événements ; CGU acceptées

Revision ID: 0017_billing
Revises: 0016_announcements
Create Date: 2026-12-13
"""
from alembic import op
import sqlalchemy as sa

revision = "0017_billing"
down_revision = "0016_announcements"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("subscription_tiers") as t:
        t.add_column(sa.Column("stripe_price_monthly", sa.String(64), nullable=True))
        t.add_column(sa.Column("stripe_price_yearly", sa.String(64), nullable=True))
        t.add_column(sa.Column("monthly_credits", sa.Integer(), nullable=False, server_default="0"))

    with op.batch_alter_table("users") as t:
        t.add_column(sa.Column("tier_source", sa.String(8), nullable=True))
        t.add_column(sa.Column("stripe_customer_id", sa.String(64), nullable=True))
        t.add_column(sa.Column("stripe_subscription_id", sa.String(64), nullable=True))
        t.add_column(sa.Column("stripe_status", sa.String(24), nullable=True))
        t.add_column(sa.Column("stripe_cancel_at_period_end", sa.Boolean(), nullable=False, server_default="false"))
        t.add_column(sa.Column("terms_accepted_version", sa.String(16), nullable=True))
        t.add_column(sa.Column("terms_accepted_at", sa.DateTime(timezone=True), nullable=True))
        t.create_unique_constraint("uq_users_stripe_customer_id", ["stripe_customer_id"])
        t.create_index("ix_users_stripe_subscription_id", ["stripe_subscription_id"])
    # Les niveaux déjà attribués l'ont été à la main
    op.execute("UPDATE users SET tier_source = 'admin' WHERE tier_id IS NOT NULL")

    op.create_table(
        "credit_packs",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("slug", sa.String(32), nullable=False, unique=True),
        sa.Column("name_fr", sa.String(40), nullable=False),
        sa.Column("name_en", sa.String(40), nullable=False),
        sa.Column("credits", sa.Integer(), nullable=False),
        sa.Column("stripe_price_id", sa.String(64), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "purchases",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("stripe_ref", sa.String(80), nullable=False, unique=True),
        sa.Column("stripe_payment_intent", sa.String(80), nullable=True),
        sa.Column("description", sa.String(120), nullable=False, server_default=""),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("credits", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("pack_id", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(12), nullable=False, server_default="paid"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_purchases_user_id", "purchases", ["user_id"])
    op.create_index("ix_purchases_stripe_payment_intent", "purchases", ["stripe_payment_intent"])
    op.create_index("ix_purchases_created_at", "purchases", ["created_at"])
    op.create_table(
        "stripe_events",
        sa.Column("id", sa.String(255), primary_key=True),
        sa.Column("type", sa.String(64), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("stripe_events")
    op.drop_table("purchases")
    op.drop_table("credit_packs")
    with op.batch_alter_table("users") as t:
        t.drop_index("ix_users_stripe_subscription_id")
        t.drop_constraint("uq_users_stripe_customer_id", type_="unique")
        for col in ("terms_accepted_at", "terms_accepted_version", "stripe_cancel_at_period_end",
                    "stripe_status", "stripe_subscription_id", "stripe_customer_id", "tier_source"):
            t.drop_column(col)
    with op.batch_alter_table("subscription_tiers") as t:
        for col in ("monthly_credits", "stripe_price_yearly", "stripe_price_monthly"):
            t.drop_column(col)
