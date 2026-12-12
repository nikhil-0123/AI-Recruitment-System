"""Align users.role server_default and lowercase existing roles

Revision ID: 005
Revises: 5f2006854794
Create Date: 2026-12-11 00:00:00+00:00

"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "005"
down_revision: Union[str, Sequence[str], None] = "5f2006854794"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Set users.role server_default to 'recruiter' and lowercase existing roles."""
    op.alter_column(
        "users",
        "role",
        existing_type=sa.String(length=30),
        server_default="recruiter",
        existing_nullable=False,
    )
    op.execute("UPDATE users SET role = LOWER(role) WHERE role <> LOWER(role)")


def downgrade() -> None:
    """Restore previous users.role server_default."""
    op.alter_column(
        "users",
        "role",
        existing_type=sa.String(length=30),
        server_default="RECRUITER",
        existing_nullable=False,
    )
