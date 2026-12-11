#!/bin/sh
# Runs the snapshot DDL on a real PostgreSQL in Docker and lists the statements that fail.
# Not part of `npm test`. Usage: npm run test:postgres  (PG_IMAGE=postgres:18 to try another version)
#
# Each option set gets a fresh database; its schema scripts run in dependency order and
# psql goes on after an error, so one run shows every failing statement.

set -u
IMAGE="${PG_IMAGE:-postgres:17}"
CONTAINER="${PG_CONTAINER:-hck-pg-plugin-tests}"
DOCKER="${DOCKER:-docker}"
SNAPSHOTS="$(cd "$(dirname "$0")/../snapshots" && pwd)"

if ! "$DOCKER" inspect "$CONTAINER" >/dev/null 2>&1; then
	"$DOCKER" run -d --name "$CONTAINER" -e POSTGRES_HOST_AUTH_METHOD=trust "$IMAGE" >/dev/null || exit 1
fi
"$DOCKER" start "$CONTAINER" >/dev/null
until "$DOCKER" exec "$CONTAINER" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done

for option_set_folder in "$SNAPSHOTS"/*/; do
	option_set="$(basename "$option_set_folder")"
	database="ref_$option_set"
	"$DOCKER" exec "$CONTAINER" psql -q -U postgres -c "DROP DATABASE IF EXISTS $database" -c "DROP DATABASE IF EXISTS reference_db" >/dev/null
	"$DOCKER" exec "$CONTAINER" psql -q -U postgres -c "CREATE DATABASE $database" >/dev/null
	echo "=== $option_set ($("$DOCKER" exec "$CONTAINER" postgres --version))"
	for schema in core sales "Mixed Schema"; do
		echo "--- $schema.sql"
		"$DOCKER" exec -i "$CONTAINER" psql -X -q -U postgres -d "$database" -v ON_ERROR_STOP=0 -f - <"$option_set_folder$schema.sql" 2>&1 |
			grep -E "ERROR|^psql:" || echo "no error"
	done
done
