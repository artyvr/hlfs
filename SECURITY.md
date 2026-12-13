# Security policy

## Supported versions

Security fixes are applied to the latest release on the `main` branch.

## Reporting a vulnerability

Please do **not** open a public issue for security problems. Report them
privately to the maintainers (for example through GitHub's "Report a
vulnerability" flow) and include:

- a short description of the issue and its impact;
- steps to reproduce;
- the affected version or commit;
- any suggested mitigation.

You can expect an acknowledgement within a few days. Please give the
maintainers reasonable time to release a fix before disclosing the issue.

## Deployment hardening

hlfs is intentionally small and has no third-party runtime dependencies. To run
it safely:

- Change the default `admin` password immediately after the first login.
- Put hlfs behind an HTTPS reverse proxy (Caddy, nginx, Traefik) if it is
  reachable from untrusted networks. hlfs itself speaks plain HTTP.
- Run the service as an unprivileged system user. The provided installer does
  this by default.
- Keep `HLFS_DB_FILE`, `HLFS_SECRET_FILE` and the environment file readable only
  by the service user (`0600`).
- Restrict `HLFS_ROOT` to the directory that should be exposed. Do not point it
  at `/`, `/etc` or a user's home directory.
- Back up the SQLite database and the signing key together; a leaked signing
  key allows forging session cookies.
- Keep the host, Python runtime and reverse proxy patched.
