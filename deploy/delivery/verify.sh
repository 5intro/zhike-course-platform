#!/usr/bin/env bash
# Run only on a disposable GitHub-hosted VM. Never connect this job to a live database.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
[[ "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ ]]
secret() { openssl rand -hex 24; }
export DB_PASSWORD="$(secret)" BOOTSTRAP_ADMIN_PASSWORD="$(secret)"
echo "::add-mask::$DB_PASSWORD"
echo "::add-mask::$BOOTSTRAP_ADMIN_PASSWORD"
export POSTGRES_PASSWORD="$(secret)"
echo "::add-mask::$POSTGRES_PASSWORD"
docker network create smoke-net
docker run -d --name db --network smoke-net -p 127.0.0.1:15432:5432 \
  -e POSTGRES_USER=postgres -e POSTGRES_DB=course_platform -e POSTGRES_PASSWORD postgres:17
trap 'docker rm -f web server db >/dev/null 2>&1 || true' EXIT
for _ in {1..40}; do
  if docker exec db pg_isready -h 127.0.0.1 -U postgres -d course_platform >/dev/null; then break; fi
  sleep 1
done
docker exec -i -e APP_DB_PASSWORD="$DB_PASSWORD" db sh -s < deploy/postgres/01-app-role.sh
export EXAM_TEST_DB_URL=jdbc:postgresql://127.0.0.1:15432/course_platform
export EXAM_TEST_DB_USER=course_app EXAM_TEST_DB_PASSWORD="$DB_PASSWORD" LAB_POSTGRES_TEST=true
export DB_URL="$EXAM_TEST_DB_URL" DB_USER=course_app
mvn -B --no-transfer-progress -f server/pom.xml verify
docker exec db createdb -U postgres -O course_app smoke
for service in server web; do
  docker build --label "org.opencontainers.image.revision=$GITHUB_SHA" \
    --label "org.opencontainers.image.source=https://github.com/$GITHUB_REPOSITORY" \
    -t "zhike-$service:$GITHUB_SHA" -f "deploy/docker/$service.Dockerfile" .
done
docker run -d --name server --network smoke-net --read-only --tmpfs /tmp:rw,size=96m \
  --cap-drop=ALL --security-opt no-new-privileges -e DB_URL=jdbc:postgresql://db:5432/smoke \
  -e DB_USER -e DB_PASSWORD -e SERVER_ADDRESS=0.0.0.0 -e BOOTSTRAP_ADMIN_ENABLED=true \
  -e BOOTSTRAP_ADMIN_PASSWORD -e COOKIE_SECURE=false "zhike-server:$GITHUB_SHA"
docker run -d --name web --network smoke-net --read-only --tmpfs /tmp:rw,size=32m \
  --cap-drop=ALL --security-opt no-new-privileges -p 127.0.0.1:18080:8080 "zhike-web:$GITHUB_SHA"
S1_SMOKE_DISPOSABLE_DB=1 S1_SMOKE_ADMIN_PASSWORD="$BOOTSTRAP_ADMIN_PASSWORD" node tools/s1-smoke.mjs
curl -fsS http://127.0.0.1:18080/ | grep -q '/assets/'
docker cp server:/app/app.jar "$RUNNER_TEMP/delivery.jar"
python3 - "$RUNNER_TEMP/delivery.jar" <<'PY'
from hashlib import sha256
from pathlib import Path
import sys, json, zipfile
prefix = 'BOOT-INF/classes/db/migration/'
source = {p.name:sha256(p.read_bytes()).hexdigest() for p in Path('database/migrations').glob('*.sql')}
with zipfile.ZipFile(sys.argv[1]) as z:
    built = {n[len(prefix):]:sha256(z.read(n)).hexdigest()
             for n in z.namelist() if n.startswith(prefix) and not n.endswith('/')}
if not source or built != source:
    sys.exit('Packaged database migrations differ from the source tree')
Path('migrations.json').write_text(json.dumps(built,sort_keys=True))
PY
if [[ "$GITHUB_EVENT_NAME" != pull_request ]]; then
  docker save "zhike-web:$GITHUB_SHA" "zhike-server:$GITHUB_SHA" | gzip -1 >images.tar.gz
fi
