#!/usr/bin/env bash
# Runs the ledger tests on a throwaway PostgreSQL cluster.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
bin=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
work=$(mktemp -d)
cp "$here"/*.sql "$work"/
as() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
[ "$(id -u)" = 0 ] && chown -R postgres "$work"
cd "$work"
trap 'as "$bin/pg_ctl" -D "$work/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
as "$bin/initdb" -D "$work/data" -U postgres --auth=trust >/dev/null
as "$bin/pg_ctl" -D "$work/data" -o "-k $work -c listen_addresses=''" -l "$work/log" -w start >/dev/null
q() { as psql -h "$work" -U postgres -X -q -v ON_ERROR_STOP=1 "$@"; }

q -f schema.sql
q -f seed_test.sql
q -f test.sql >/dev/null

# 20 payments of 100 at the same moment from an account holding 1000: exactly 10 may pass.
rib=$(q -tA -c 'SELECT rib FROM nakhla.accounts WHERE id = 1')
for i in $(seq 1 20); do
  q -tA -c "SELECT nakhla.transfer(2, 3, '$rib', 100, '', 'parallel-key-00000$i')" >/dev/null 2>&1 &
done
wait
left=$(q -tA -c 'SELECT balance FROM nakhla.accounts WHERE id = 3')
paid=$(q -tA -c 'SELECT count(*) FROM nakhla.transfers WHERE customer_id = 2')
chain=$(q -tA -c 'SELECT coalesce(nakhla.audit_verify(), 0)')
[ "$left" = 0 ] && [ "$paid" = 10 ] && [ "$chain" = 0 ] || { echo "FAIL balance=$left paid=$paid chain=$chain"; exit 1; }
echo "ledger tests passed"
