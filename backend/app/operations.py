"""Typed mutation contract; expected versions refer to the start of an atomic batch."""
from typing import Annotated, Literal
from pydantic import Field, StringConstraints, model_validator
from app.models import StrictModel, Identifier, Title, ColumnId, MAX_CARD_DETAILS, MAX_COLUMN_TITLE

Version = Annotated[int, Field(ge=0, le=2**63 - 1)]
Position = Annotated[int, Field(ge=0, le=2**31 - 1)]
Details = Annotated[str, StringConstraints(max_length=MAX_CARD_DETAILS)]


class CreateCard(StrictModel):
    type: Literal['create_card']
    id: Identifier
    column_id: ColumnId
    title: Title
    details: Details = ''
    position: Position | None = None


class CardOperation(StrictModel):
    id: Identifier
    expected_version: Version


class UpdateCard(CardOperation):
    type: Literal['update_card']
    title: Title | None = None
    details: Details | None = None

    @model_validator(mode='after')
    def changed_fields(self):
        if self.title is None and self.details is None:
            raise ValueError('Provide a title or details')
        return self


class MoveCard(CardOperation):
    type: Literal['move_card']
    column_id: ColumnId
    position: Position | None = None


class DeleteCard(CardOperation):
    type: Literal['delete_card']


class RestoreCard(CardOperation):
    type: Literal['restore_card']
    column_id: ColumnId | None = None
    position: Position | None = None


class RenameColumn(StrictModel):
    type: Literal['rename_column']
    id: ColumnId
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_COLUMN_TITLE)]
    expected_version: Version


class Assign(CardOperation):
    type: Literal['assign', 'unassign']
    user_id: Annotated[int, Field(gt=0, le=2**63 - 1)]


Operation = Annotated[CreateCard | UpdateCard | MoveCard | DeleteCard | RestoreCard | RenameColumn | Assign,
                      Field(discriminator='type')]


class OperationBatch(StrictModel):
    operations: Annotated[list[Operation], Field(min_length=1, max_length=100)]


def diff_boards(before, after) -> list[dict]:
    """Adapter for the current UI and full-board assistant; never a second storage path."""
    result = []
    old = {card.id: (column.id, index, card) for column in before.columns for index, card in enumerate(column.cards)}
    new = {card.id: (column.id, index, card) for column in after.columns for index, card in enumerate(column.cards)}
    reordered = set()
    for column, target in zip(before.columns, after.columns):
        previous_order = [k.id for k in column.cards if k.id in new and new[k.id][0] == column.id]
        target_order = [k.id for k in target.cards if k.id in old and old[k.id][0] == column.id]
        if previous_order != target_order:
            reordered.add(column.id)
        if column.title != target.title:
            result.append(dict(type='rename_column', id=column.id, title=target.title, expected_version=column.version))
    for id, (_, _, card) in old.items():
        if id not in new:
            result.append(dict(type='delete_card', id=id, expected_version=card.version))
    for id, (column, position, card) in new.items():
        if id not in old:
            result.append(dict(type='create_card', id=id, column_id=column, position=position, title=card.title, details=card.details))
        else:
            previous_column, _, previous = old[id]
            if (previous.title, previous.details) != (card.title, card.details):
                result.append(dict(type='update_card', id=id, title=card.title, details=card.details, expected_version=previous.version))
            if previous_column != column or column in reordered:
                result.append(dict(type='move_card', id=id, column_id=column, position=position, expected_version=previous.version))
    return result
