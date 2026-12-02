"""add_ai_config_to_user_preferences

Revision ID: c4d8e9f1a2b3
Revises: 8a2e57b57ab3
Create Date: 2026-12-02 13:10:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c4d8e9f1a2b3'
down_revision: Union[str, None] = '8a2e57b57ab3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('user_preferences', schema=None) as batch_op:
        batch_op.add_column(sa.Column('ai_provider', sa.String(length=20), nullable=False, server_default='auto'))
        batch_op.add_column(sa.Column('ai_model', sa.String(length=100), nullable=True))
        batch_op.add_column(sa.Column('ai_api_key_encrypted', sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('user_preferences', schema=None) as batch_op:
        batch_op.drop_column('ai_api_key_encrypted')
        batch_op.drop_column('ai_model')
        batch_op.drop_column('ai_provider')
