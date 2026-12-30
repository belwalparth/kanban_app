"""Explicit live structured chat check against a disposable synthetic board."""

import asyncio
import re
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import HTTPException

from app.boards import read_board, resolve_board_id, apply_operations
from app.chat import ChatRequest, SignedProposal, answer_chat, apply_confirmed_proposal
from app.database import find_user, initialize, SEED_PATH
from app.models import Card, Board
from app.operations import OperationBatch
from app.normalization import contents
from app.openrouter import OpenRouterClient, OpenRouterError


async def check() -> None:
    ai = OpenRouterClient()
    with TemporaryDirectory(prefix="kanban-ai-check-") as directory:
        path = Path(directory) / "synthetic.db"
        initialize(path)
        user = find_user(path, "user")
        board_id = resolve_board_id(user, path)
        seed = Board.model_validate_json(SEED_PATH.read_text(encoding='utf-8'))
        apply_operations(board_id, OperationBatch(operations=[dict(type='create_card', id=card.id,
            column_id=column.id, title=card.title, details=card.details)
            for column in seed.columns for card in column.cards]), user, path)
        original = read_board(user, path)
        answer = await answer_chat(ChatRequest(
            revision=original.revision,
            message="How many cards are currently on this board? Include the numeric count in your reply. Do not change anything.",
        ), user, path, ai)
        if answer.updated or answer.state != original or not re.search(r"\b6\b", answer.reply):
            raise OpenRouterError("Live answer-only check failed; no real board was touched.")

        changed = await answer_chat(ChatRequest(
            revision=original.revision,
            message="Create a card with id ai-check-1, title AI live check, and details Synthetic check in todo. "
                    "Also change the title of card-1 to Onboarding updated, keeping its details. "
                    "Move card-3 from todo to done, appending it there. Keep all other cards, IDs, text, and column titles unchanged.",
        ), user, path, ai)
        expected = original.board.model_copy(deep=True)
        expected.columns[0].cards[0].title = "Onboarding updated"
        expected.columns[1].cards.append(Card(id="ai-check-1", title="AI live check", details="Synthetic check"))
        expected.columns[4].cards.append(expected.columns[1].cards.pop(0))
        proposal = changed.proposal
        if changed.updated or proposal is None or read_board(user, path) != original:
            raise OpenRouterError('Live proposal changed the board before confirmation.')
        operations = {op.type: op for op in proposal.operations}
        if len(proposal.operations) != 3 or set(operations) != {'create_card', 'update_card', 'move_card'}:
            raise OpenRouterError('Live proposal does not match the requested synthetic changes.')
        create, edit, move = (operations[k] for k in ('create_card', 'update_card', 'move_card'))
        if (create.id != 'ai-check-1' or create.title != 'AI live check' or create.details != 'Synthetic check'
                or create.column_id != 'todo' or create.position not in (None, 0, 1)
                or edit.id != 'card-1' or edit.title != 'Onboarding updated'
                or edit.details not in (None, original.board.columns[0].cards[0].details)
                or move.id != 'card-3' or move.column_id != 'done' or move.position not in (None, 1)):
            raise OpenRouterError('Live proposal differs from the reviewed synthetic request.')
        changed = apply_confirmed_proposal(SignedProposal(user_id=user.id, board_id=board_id,
            session='operator-synthetic-check', revision=proposal.revision, operations=proposal.operations), user, path)
        if not changed.updated or changed.state.revision != original.revision + 1 or contents(changed.state.board) != contents(expected):
            raise OpenRouterError("Live multi-card update check failed; no real board was touched.")
        if read_board(user, path) != changed.state:
            raise OpenRouterError("Live update was not persisted in the temporary database.")
    print(f"Model: {ai.model}")
    print("Answer-only reply validated; revision unchanged.")
    print("Synthetic card creation, editing, and movement reviewed, then saved atomically.")
    print("Temporary database removed; your saved board was not read or changed.")


if __name__ == "__main__":
    try:
        asyncio.run(check())
    except (OpenRouterError, HTTPException) as error:
        message = error.detail if isinstance(error, HTTPException) else str(error)
        print(f"Chat check failed: {message}", file=sys.stderr)
        raise SystemExit(1) from None
