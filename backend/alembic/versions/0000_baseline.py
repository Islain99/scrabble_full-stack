"""baseline : tables users et game_histories d'origine

Revision ID: 0000_baseline
Revises:
Create Date: 2026-12-10

Les tables `users` et `game_histories` ont été créées par `create_all` avant
la mise en place d'Alembic : aucune migration ne les créait, si bien qu'une
base vide ne pouvait pas être construite par `alembic upgrade head` (la
première migration modifie `users`).

Cette révision les crée dans leur état d'avant `a1b2c3d4e5f6` (sans les
colonnes ni les index ajoutés ensuite). Sur une base existante (production),
elle est considérée comme déjà appliquée : `alembic_version` y pointe sur une
révision qui en descend, donc rien n'est rejoué.
"""
from alembic import op
import sqlalchemy as sa

revision = "0000_baseline"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("firebase_uid", sa.String(128), nullable=False),
        sa.Column("email", sa.String(255), nullable=False, unique=True),
        sa.Column("display_name", sa.String(64), nullable=False),
        sa.Column("avatar_url", sa.String(512), nullable=True),
        sa.Column("bio", sa.Text(), nullable=True),
        sa.Column("auth_provider", sa.String(32), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("is_verified", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("games_played", sa.Integer(), nullable=False),
        sa.Column("games_won", sa.Integer(), nullable=False),
        sa.Column("total_score", sa.Integer(), nullable=False),
        sa.Column("best_score", sa.Integer(), nullable=False),
        sa.Column("best_word_score", sa.Integer(), nullable=False),
        sa.Column("best_word", sa.String(32), nullable=True),
        sa.Column("average_score", sa.Float(), nullable=False),
    )
    op.create_index("ix_users_firebase_uid", "users", ["firebase_uid"], unique=True)

    op.create_table(
        "game_histories",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("game_id", sa.String(64), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_score", sa.Integer(), nullable=False),
        sa.Column("ai_name", sa.String(64), nullable=False),
        sa.Column("ai_score", sa.Integer(), nullable=False),
        sa.Column("ai_difficulty", sa.String(16), nullable=False),
        sa.Column("won", sa.Boolean(), nullable=False),
        sa.Column("duration_seconds", sa.Integer(), nullable=True),
        sa.Column("turns_count", sa.Integer(), nullable=False),
        sa.Column("best_word", sa.String(32), nullable=True),
        sa.Column("best_word_score", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_game_histories_game_id", "game_histories", ["game_id"], unique=True)
    op.create_index("ix_game_histories_user_id", "game_histories", ["user_id"])
    op.create_index("ix_game_histories_user_created", "game_histories", ["user_id", "created_at"])


def downgrade() -> None:
    op.drop_table("game_histories")
    op.drop_table("users")
