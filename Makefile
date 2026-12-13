# hlfs — common tasks.
#
# All targets are optional; the project only needs Python 3.11+.

PYTHON ?= python3
PORT ?= 8080
ROOT ?= ./files
COMPOSE ?= docker compose

.PHONY: help run test compile clean \
	docker-build docker-run docker-up docker-down docker-logs docker-bind

help:
	@printf '%s\n' \
		'run          start a local server on PORT=$(PORT) with data in ./data' \
		'test         compile and run the backend test suite' \
		'compile      byte-compile server.py and test_hlfs.py' \
		'docker-build build the container image (hlfs:local)' \
		'docker-run   run the container with ./files and ./state bind-mounted' \
		'docker-up    build and start the Compose stack (named volumes)' \
		'docker-down  stop and remove the Compose stack' \
		'docker-logs  follow Compose logs' \
		'docker-bind  build and start the bind-mount Compose stack' \
		'clean        remove __pycache__ and local runtime data'

run:
	HLFS_ROOT=$(ROOT) HLFS_PASSWORD=$${HLFS_PASSWORD:-admin} HLFS_PORT=$(PORT) \
	HLFS_DB_FILE=./data/hlfs.sqlite3 HLFS_SETTINGS_FILE=./data/settings.json \
	HLFS_SECRET_FILE=./data/secret.key $(PYTHON) server.py

compile:
	$(PYTHON) -m py_compile server.py test_hlfs.py

test: compile
	$(PYTHON) test_hlfs.py

docker-build:
	docker build -t hlfs:local .

docker-run:
	docker run --rm -p $(PORT):8080 \
		-e HLFS_PASSWORD=$${HLFS_PASSWORD:-admin} \
		-v "$$(pwd)/files:/data" -v "$$(pwd)/state:/state" hlfs:local

docker-up:
	$(COMPOSE) up -d --build

docker-down:
	$(COMPOSE) down

docker-logs:
	$(COMPOSE) logs -f

docker-bind:
	$(COMPOSE) -f docker-compose.bind.yml up -d --build

clean:
	rm -rf __pycache__ data
