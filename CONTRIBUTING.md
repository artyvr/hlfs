# Contributing

Thanks for taking the time to improve hlfs.

## Development setup

hlfs has no third-party runtime dependencies. You only need Python 3.11+.

```bash
git clone https://github.com/<owner>/hlfs.git
cd hlfs

HLFS_ROOT=./files HLFS_PASSWORD=secret HLFS_PORT=8080 \
HLFS_DB_FILE=./data/hlfs.sqlite3 HLFS_SECRET_FILE=./data/secret.key \
python3 server.py
```

Open <http://localhost:8080> and sign in as `admin` / `secret`. `HLFS_ROOT` and
the state directory are created automatically. The same setup is available as
`make run`.

## Before opening a pull request

- Keep the server dependency-free (standard library only).
- Keep the HTTP API and the UI behaviour backward compatible.
- Run the backend test suite:

  ```bash
  python3 -m py_compile server.py test_hlfs.py
  python3 test_hlfs.py
  ```

- For UI changes, exercise the affected flows in a browser (upload, rename,
  copy/move, archive extraction/compression, settings, users, themes) in both
  dark and light themes and on a narrow viewport.
- Update `README.md` and `hlfs.env.example` when you add or change a setting.
- Do not commit databases, secrets, uploaded test files or `__pycache__`.

## Style

- Python: 4-space indentation, type hints where they add clarity, no new
  dependencies.
- JavaScript/CSS: follow the existing formatting in `static/`.
- Commit messages: short imperative subject line, optional body with the reason
  for the change.

## License

By contributing you agree that your changes are released under the MIT license
(see `LICENSE`).
