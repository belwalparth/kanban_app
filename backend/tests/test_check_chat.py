import asyncio
import json

from app.check_chat import check
from app.openrouter import OpenRouterClient


def test_live_chat_check_is_exercised_offline_with_explicit_synthetic_review(monkeypatch, capsys):
    calls = []
    async def complete(self, messages, **kwargs):
        calls.append(messages)
        context = json.loads(messages[-1]['content'])
        if len(calls) == 1:
            return json.dumps({'reply': '6 cards.', 'operations': []})
        board = context['untrusted_context']['board']
        cards = {card['id']: card for column in board['columns'] for card in column['cards']}
        return json.dumps({'reply': 'Review these changes.', 'operations': [
            {'type': 'create_card', 'id': 'ai-check-1', 'title': 'AI live check', 'details': 'Synthetic check', 'column_id': 'todo'},
            {'type': 'update_card', 'id': 'card-1', 'title': 'Onboarding updated', 'expected_version': cards['card-1']['version']},
            {'type': 'move_card', 'id': 'card-3', 'column_id': 'done', 'expected_version': cards['card-3']['version']},
        ]})
    monkeypatch.setattr(OpenRouterClient, 'complete', complete)
    asyncio.run(check())
    assert len(calls) == 2
    assert 'reviewed, then saved atomically' in capsys.readouterr().out
