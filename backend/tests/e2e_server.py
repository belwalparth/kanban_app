"""Serve the production export with disposable local storage. No external credentials."""
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def main():
    for name in ('DATABASE_URL', 'DATABASE_MIGRATION_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET',
                 'OPENROUTER_API_KEY', 'VERCEL'):
        os.environ.pop(name, None)
    os.environ.update(APP_ENV='local', APP_BASE_URL='http://localhost:8000', ALLOW_DEMO_LOGIN='true',
                      SESSION_SECRET='disposable-browser-test-session-secret')
    import uvicorn
    from app.main import create_app
    export = Path(__file__).resolve().parents[2] / 'frontend' / 'out'
    with TemporaryDirectory(prefix='kanban-e2e-') as directory:
        app = create_app(static_dir=export, database_path=Path(directory) / 'e2e.db')
        uvicorn.run(app, host='127.0.0.1', port=8000, access_log=False)


if __name__ == '__main__':
    main()
