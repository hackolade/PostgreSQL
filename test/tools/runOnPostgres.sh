#!/bin/sh
# Runs the snapshot DDL on a real PostgreSQL in Docker and lists the statements that fail.
# Not part of `npm test`. Usage: npm run test:postgres  (PG_IMAGE=postgres:18 to try another version)
#
# Each option set gets a fresh database and its schema scripts run in name order, so a schema that
# others depend on needs a name that sorts first. psql goes on after an error, so one run shows every
# failing statement. Every schema script starts with the model's CREATE DATABASE, so that database
# is dropped before each script.

set -u
IMAGE="${PG_IMAGE:-postgres:17}"
CONTAINER="${PG_CONTAINER:-hck-pg-plugin-tests}"
DOCKER="${DOCKER:-docker}"
SNAPSHOTS="$(cd "$(dirname "$0")/../snapshots" && pwd)"
MODEL_DATABASE=reference_db

psql_admin() {
	"$DOCKER" exec "$CONTAINER" psql -q -U postgres "$@" >/dev/null 2>&1
}

if ! "$DOCKER" inspect "$CONTAINER" >/dev/null 2>&1; then
	"$DOCKER" run -d --name "$CONTAINER" -e POSTGRES_HOST_AUTH_METHOD=trust "$IMAGE" >/dev/null || exit 1
fi
"$DOCKER" start "$CONTAINER" >/dev/null
until "$DOCKER" exec "$CONTAINER" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done

for option_set_folder in "$SNAPSHOTS"/*/; do
	option_set="$(basename "$option_set_folder")"
	database="ref_$option_set"
	psql_admin -c "DROP DATABASE IF EXISTS $database" -c "CREATE DATABASE $database"
	echo "=== $option_set ($("$DOCKER" exec "$CONTAINER" postgres --version))"
	for script in "$option_set_folder"*.sql; do
		echo "--- $(basename "$script")"
		psql_admin -c "DROP DATABASE IF EXISTS $MODEL_DATABASE"
		"$DOCKER" exec -i "$CONTAINER" psql -X -q -U postgres -d "$database" -v ON_ERROR_STOP=0 -f - <"$script" 2>&1 |
			grep -E "ERROR|^psql:" || echo "no error"
	done
done

"$DOCKER" stop "$CONTAINER" >/dev/null
