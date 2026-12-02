"""add_free_tokens_tracking

Revision ID: d5e9f0a1b2c3
Revises: c4d8e9f1a2b3
Create Date: 2026-12-02 14:35:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd5e9f0a1b2c3'
down_revision: Union[str, None] = 'c4d8e9f1a2b3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('user_preferences', schema=None) as batch_op:
        batch_op.add_column(sa.Column('ai_free_tokens_used', sa.Integer(), nullable=False, server_default='0'))
        batch_op.add_column(sa.Column('ai_free_tokens_limit', sa.Integer(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('user_preferences', schema=None) as batch_op:
        batch_op.drop_column('ai_free_tokens_limit')
        batch_op.drop_column('ai_free_tokens_used')
