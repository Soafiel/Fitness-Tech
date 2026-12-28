set -eu
cd "$(dirname "$0")/.."
test -f .env
grep -Eq '^DOMAIN=.+\..+' .env
if grep -Eq '^DOMAIN=fitness\.example\.com$|^DB_PASSWORD=journal-local-change-before-deploy$' .env; then
    printf '%s\n' 'Ustaw własną domenę i hasło bazy w .env.'
    exit 1
fi
umask 077
mkdir -p backups
stack() {
    docker compose -f compose.yaml -f compose.production.yaml "$@"
}
stack config -q
stack build
stack up -d --wait db
backup="backups/journal-$(date -u +%Y%m%dT%H%M%SZ).dump"
stack exec -T db sh -ec 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$backup.tmp"
stack exec -T db pg_restore -l < "$backup.tmp" > /dev/null
mv "$backup.tmp" "$backup"
stack up -d --wait --wait-timeout 240
stack ps
