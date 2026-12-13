#
# hlfs container image. Build with:
#   docker build -t hlfs:local .
#
# The image runs as an unprivileged user. Override HLFS_UID/HLFS_GID at build
# time to match the owner of host directories used with bind mounts:
#   docker build --build-arg HLFS_UID=1000 --build-arg HLFS_GID=1000 -t hlfs:local .

ARG PYTHON_VERSION=3.13
FROM python:${PYTHON_VERSION}-slim

LABEL org.opencontainers.image.title="hlfs" \
      org.opencontainers.image.description="Dependency-free self-hosted file server with a modern UI" \
      org.opencontainers.image.licenses="MIT"

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    HLFS_ROOT=/data \
    HLFS_HOST=0.0.0.0 \
    HLFS_PORT=8080 \
    HLFS_DB_FILE=/state/hlfs.sqlite3 \
    HLFS_SECRET_FILE=/state/secret.key \
    HLFS_SETTINGS_FILE=/state/settings.json

# Match these to the owner of the host directories when using bind mounts.
ARG HLFS_UID=10001
ARG HLFS_GID=10001

WORKDIR /app

COPY server.py ./
COPY static ./static

RUN groupadd --gid "${HLFS_GID}" hlfs \
    && useradd --uid "${HLFS_UID}" --gid "${HLFS_GID}" \
         --home-dir /app --shell /usr/sbin/nologin hlfs \
    && mkdir -p /data /state \
    && chown -R hlfs:hlfs /data /state /app

USER hlfs

# /data  is exposed to visitors (HLFS_ROOT)
# /state is private: SQLite database, signing key and legacy settings
EXPOSE 8080
VOLUME ["/data", "/state"]

STOPSIGNAL SIGTERM

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD python3 -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.environ.get('HLFS_PORT', '8080') + '/healthz', timeout=4)"

CMD ["python3", "/app/server.py"]
