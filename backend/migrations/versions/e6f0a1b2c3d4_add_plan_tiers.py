"""add_plan_tiers

Revision ID: e6f0a1b2c3d4
Revises: d5e9f0a1b2c3
Create Date: 2026-12-02 16:05:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e6f0a1b2c3d4'
down_revision: Union[str, None] = 'd5e9f0a1b2c3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('user_preferences', schema=None) as batch_op:
        batch_op.add_column(sa.Column('plan_tier', sa.String(length=20), nullable=False, server_default='basic'))
        batch_op.add_column(sa.Column('plan_license_key', sa.String(length=120), nullable=True))
        batch_op.add_column(sa.Column('plan_updated_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('user_preferences', schema=None) as batch_op:
        batch_op.drop_column('plan_updated_at')
        batch_op.drop_column('plan_license_key')
        batch_op.drop_column('plan_tier')
