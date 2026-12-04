#!/usr/bin/env bash
# Run full Sekke CI checks on an Ubuntu server using Docker (no Node required on the host).
#
# Usage:
#   ./scripts/remote-check.sh <branch>
#
# Clones/fetches the repository into /root/dev/sekke-ci (never touches /opt/sekke),
# runs all checks in isolated Docker containers/networks/images with unique names so
# nothing conflicts with the production `sekke-*` stack, cleans up afterwards, prints
# a PASS/FAIL summary, and saves the full log to /root/dev/sekke-ci-logs/.

set -Eeuo pipefail

REPO_URL="${SEKKE_REPO_URL:-https://github.com/MaziarAshtari/Sekke.git}"
WORK_DIR="${SEKKE_CI_DIR:-/root/dev/sekke-ci}"
LOG_DIR="${SEKKE_CI_LOG_DIR:-/root/dev/sekke-ci-logs}"
NODE_IMAGE="${SEKKE_CI_NODE_IMAGE:-node:24-bookworm}"
POSTGRES_IMAGE="${SEKKE_CI_POSTGRES_IMAGE:-postgres:17-alpine}"
NPM_CACHE_VOL="${SEKKE_CI_NPM_CACHE_VOL:-ci-sekke-npm-cache}"
CI_SESSION_SECRET="ci-only-placeholder-secret-0123456789abcdef"

TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"
RUN_ID="ci-sekke-${TIMESTAMP}-$$"
NET_NAME="${RUN_ID}-net"
PG_CONTAINER="${RUN_ID}-pg"
COMPOSE_PROJECT="${RUN_ID}"
BUILDER_IMAGE="ci-sekke-builder:${RUN_ID}"
RUNNER_IMAGE="ci-sekke-runner:${RUN_ID}"
DB_URL="postgresql://sekke:sekke@db:5432/sekke_test"

BRANCH=""
SAFE_BRANCH=""
LOG_FILE=""
COMMIT_INFO="(not checked out)"
SCRIPT_START_TS="$(date +%s)"
CLEANED_UP=0
LAST_STEP_OK=0

STEP_NAMES=()
STEP_STATUSES=()
STEP_DURATIONS=()
FAILED_STEPS=()

usage() {
  cat <<'EOF'
Usage: ./scripts/remote-check.sh <branch>

Runs full Sekke CI checks inside Docker against <branch> in /root/dev/sekke-ci.
Full logs are saved to /root/dev/sekke-ci-logs/<branch>-<timestamp>.log.
EOF
}

cleanup() {
  local exit_code=$?
  if [[ "$CLEANED_UP" -eq 1 ]]; then
    return
  fi
  CLEANED_UP=1

  local cids
  cids="$(docker ps -aq --filter "label=sekke.ci.run=${RUN_ID}" 2>/dev/null || true)"
  if [[ -n "$cids" ]]; then
    # shellcheck disable=SC2086
    docker rm -f $cids >/dev/null 2>&1 || true
  fi
  docker rm -f "$PG_CONTAINER" >/dev/null 2>&1 || true
  docker network rm "$NET_NAME" >/dev/null 2>&1 || true
  docker image rm -f "$BUILDER_IMAGE" "$RUNNER_IMAGE" >/dev/null 2>&1 || true

  return "$exit_code"
}

on_signal() {
  echo "" >&2
  echo "Interrupted; cleaning up Docker resources for ${RUN_ID}..." >&2
  exit 130
}

record_step() {
  local name="$1"
  local status="$2"
  local duration="$3"
  STEP_NAMES+=("$name")
  STEP_STATUSES+=("$status")
  STEP_DURATIONS+=("$duration")
  if [[ "$status" == "FAIL" ]]; then
    FAILED_STEPS+=("$name")
  fi
}

# Runs a step function in a subshell with errexit enabled and captures its output to LOG_FILE.
# Never call run_step inside `if`, `&&`, `||`, or `!`; check LAST_STEP_OK afterwards instead.
run_step() {
  local name="$1"
  local fn="$2"
  local start_ts end_ts elapsed rc

  printf '==> %-38s ' "$name"
  {
    printf '\n============================================================\n'
    printf '[%s] STEP START: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$name"
    printf '============================================================\n'
  } >>"$LOG_FILE"

  start_ts="$(date +%s)"
  set +e
  ( trap - INT TERM; set -Eeuo pipefail; "$fn" ) >>"$LOG_FILE" 2>&1
  rc=$?
  set -e
  end_ts="$(date +%s)"
  elapsed=$((end_ts - start_ts))

  if [[ "$rc" -eq 0 ]]; then
    printf 'PASS (%ss)\n' "$elapsed"
    printf '[%s] STEP PASS: %s (%ss)\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$name" "$elapsed" >>"$LOG_FILE"
    record_step "$name" "PASS" "${elapsed}s"
    LAST_STEP_OK=1
  else
    printf 'FAIL (%ss, exit %s)\n' "$elapsed" "$rc"
    printf '[%s] STEP FAIL: %s (%ss, exit %s)\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$name" "$elapsed" "$rc" >>"$LOG_FILE"
    record_step "$name" "FAIL" "${elapsed}s"
    LAST_STEP_OK=0
  fi
}

skip_step() {
  local name="$1"
  local reason="$2"
  printf '==> %-38s SKIP (%s)\n' "$name" "$reason"
  printf '\n[%s] STEP SKIP: %s (%s)\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$name" "$reason" >>"$LOG_FILE"
  record_step "$name" "SKIP" "-"
}

# Helper to execute a command inside a throwaway Node container with the repo and npm cache mounted.
# Usage: run_node <step-tag> [extra docker run args...] -- <command...>
run_node() {
  local step_tag="$1"
  shift
  local -a extra_args=()
  while [[ $# -gt 0 && "$1" != "--" ]]; do
    extra_args+=("$1")
    shift
  done
  shift # consume "--"

  local -a cmd=(
    docker run --rm
    --name "${RUN_ID}-${step_tag}"
    --label "sekke.ci.run=${RUN_ID}"
    -v "${WORK_DIR}:/app"
    -v "${NPM_CACHE_VOL}:/npm-cache"
    -w /app
    -e npm_config_cache=/npm-cache
    -e NEXT_TELEMETRY_DISABLED=1
    -e CI=true
  )
  if [[ "$(id -u)" -ne 0 ]]; then
    cmd+=(--user "$(id -u):$(id -g)" -e HOME=/tmp)
  fi
  if [[ "${#extra_args[@]}" -gt 0 ]]; then
    cmd+=("${extra_args[@]}")
  fi
  cmd+=("$NODE_IMAGE" "$@")
  "${cmd[@]}"
}

step_git_sync() {
  mkdir -p "$(dirname "$WORK_DIR")"
  if [[ ! -d "${WORK_DIR}/.git" ]]; then
    git clone --origin origin "$REPO_URL" "$WORK_DIR"
  fi
  git -C "$WORK_DIR" fetch --prune origin
  if ! git -C "$WORK_DIR" rev-parse --verify --quiet "refs/remotes/origin/${BRANCH}" >/dev/null; then
    echo "ERROR: Remote branch 'origin/${BRANCH}' not found in ${REPO_URL}." >&2
    return 1
  fi
  git -C "$WORK_DIR" checkout --force -B "$BRANCH" "refs/remotes/origin/${BRANCH}"
  git -C "$WORK_DIR" reset --hard "refs/remotes/origin/${BRANCH}"
  git -C "$WORK_DIR" clean -fdx
  git -C "$WORK_DIR" log -1 --oneline
}

step_npm_ci() {
  docker volume create "$NPM_CACHE_VOL" >/dev/null
  if [[ "$(id -u)" -ne 0 ]]; then
    docker run --rm \
      --name "${RUN_ID}-cache-init" \
      --label "sekke.ci.run=${RUN_ID}" \
      --network none \
      -v "${NPM_CACHE_VOL}:/npm-cache" \
      "$NODE_IMAGE" \
      chown -R "$(id -u):$(id -g)" /npm-cache
  fi
  run_node npm-ci -- npm ci --no-audit --no-fund
}

step_lint() {
  run_node lint -- npm run lint
}

step_typecheck() {
  run_node typecheck -- npm run typecheck
}

step_db_setup() {
  docker network create "$NET_NAME" >/dev/null
  docker run -d \
    --name "$PG_CONTAINER" \
    --label "sekke.ci.run=${RUN_ID}" \
    --network "$NET_NAME" \
    --network-alias db \
    -e POSTGRES_USER=sekke \
    -e POSTGRES_PASSWORD=sekke \
    -e POSTGRES_DB=sekke_test \
    -e TZ=Asia/Tehran \
    "$POSTGRES_IMAGE" >/dev/null

  local ready=0
  local i
  for i in $(seq 1 30); do
    # Use -h 127.0.0.1 so the temporary init-only Unix socket server does not report ready early.
    if docker exec "$PG_CONTAINER" pg_isready -h 127.0.0.1 -p 5432 -U sekke -d sekke_test >/dev/null 2>&1 \
      && docker exec -e PGPASSWORD=sekke "$PG_CONTAINER" psql -h 127.0.0.1 -U sekke -d sekke_test -c "SELECT 1" >/dev/null 2>&1; then
      ready=1
      break
    fi
    sleep 1
  done

  if [[ "$ready" -ne 1 ]]; then
    echo "ERROR: Throwaway PostgreSQL container did not become ready within 30s." >&2
    docker logs "$PG_CONTAINER" >&2 || true
    return 1
  fi

  run_node db-migrate-seed \
    --network "$NET_NAME" \
    -e "DATABASE_URL=${DB_URL}" \
    -- sh -c 'npm run db:deploy && npm run db:seed'
}

step_tests() {
  run_node tests \
    --network "$NET_NAME" \
    -e "DATABASE_URL=${DB_URL}" \
    -e "TEST_DATABASE_URL=${DB_URL}" \
    -e "SESSION_SECRET=${CI_SESSION_SECRET}" \
    -- npm test
}

step_build() {
  run_node build \
    -e "SESSION_SECRET=${CI_SESSION_SECRET}" \
    -- npm run build
}

step_compose_default() {
  local cfg
  cd "$WORK_DIR"
  env -u COMPOSE_FILE docker compose -p "$COMPOSE_PROJECT" --env-file .env.example \
    -f docker-compose.yml config --quiet
  cfg="$(env -u COMPOSE_FILE docker compose -p "$COMPOSE_PROJECT" --env-file .env.example \
    -f docker-compose.yml config --format json)"
  printf '%s\n' "$cfg" | docker run --rm -i \
    --name "${RUN_ID}-ports-default" \
    --label "sekke.ci.run=${RUN_ID}" \
    --network none \
    -v "${WORK_DIR}:/app:ro" \
    -w /app \
    "$NODE_IMAGE" \
    node scripts/check-compose-ports.mjs
}

step_compose_behind_proxy() {
  local cfg
  cd "$WORK_DIR"
  env -u COMPOSE_FILE docker compose -p "$COMPOSE_PROJECT" --env-file .env.example \
    -f docker-compose.yml -f docker-compose.behind-proxy.yml config --quiet
  cfg="$(env -u COMPOSE_FILE docker compose -p "$COMPOSE_PROJECT" --env-file .env.example \
    -f docker-compose.yml -f docker-compose.behind-proxy.yml config --format json)"
  printf '%s\n' "$cfg" | docker run --rm -i \
    --name "${RUN_ID}-ports-proxy" \
    --label "sekke.ci.run=${RUN_ID}" \
    --network none \
    -v "${WORK_DIR}:/app:ro" \
    -w /app \
    "$NODE_IMAGE" \
    node scripts/check-compose-ports.mjs --loopback-only
}

step_docker_build_builder() {
  DOCKER_BUILDKIT=1 docker build --progress=plain --target builder -t "$BUILDER_IMAGE" "$WORK_DIR"
}

step_docker_build_runner() {
  DOCKER_BUILDKIT=1 docker build --progress=plain --target runner -t "$RUNNER_IMAGE" "$WORK_DIR"
}

print_summary() {
  local total_elapsed passed_count total_count i overall
  total_elapsed=$(( $(date +%s) - SCRIPT_START_TS ))
  total_count="${#STEP_NAMES[@]}"
  passed_count=0
  for i in "${!STEP_STATUSES[@]}"; do
    if [[ "${STEP_STATUSES[$i]}" == "PASS" ]]; then
      passed_count=$((passed_count + 1))
    fi
  done

  if [[ "${#FAILED_STEPS[@]}" -eq 0 && "$passed_count" -eq "$total_count" ]]; then
    overall="PASS"
  else
    overall="FAIL"
  fi

  printf '\n============================================================\n'
  printf 'Sekke remote-check summary\n'
  printf 'Branch : %s\n' "$BRANCH"
  printf 'Commit : %s\n' "$COMMIT_INFO"
  printf 'Run ID : %s\n' "$RUN_ID"
  printf 'Log    : %s\n' "$LOG_FILE"
  printf '------------------------------------------------------------\n'
  for i in "${!STEP_NAMES[@]}"; do
    printf '  %-4s  %-38s (%s)\n' "${STEP_STATUSES[$i]}" "${STEP_NAMES[$i]}" "${STEP_DURATIONS[$i]}"
  done
  printf '------------------------------------------------------------\n'
  printf 'Result : %s (%d/%d passed, total %ss)\n' "$overall" "$passed_count" "$total_count" "$total_elapsed"
  if [[ "${#FAILED_STEPS[@]}" -gt 0 ]]; then
    local failed_list
    failed_list="$(printf '%s, ' "${FAILED_STEPS[@]}")"
    printf 'Failed : %s\n' "${failed_list%, }"
  fi
  printf '============================================================\n'
}

main() {
  if [[ $# -eq 1 && ( "$1" == "-h" || "$1" == "--help" ) ]]; then
    usage
    exit 0
  fi

  if [[ $# -ne 1 || -z "${1:-}" ]]; then
    usage >&2
    exit 2
  fi

  BRANCH="${1#origin/}"
  SAFE_BRANCH="$(printf '%s' "$BRANCH" | sed 's/[^A-Za-z0-9._-]/-/g')"

  # Never touch the production deployment directory.
  case "$WORK_DIR" in
    /opt/sekke|/opt/sekke/*)
      echo "ERROR: Refusing to run in production directory: ${WORK_DIR}" >&2
      exit 1
      ;;
  esac

  # Prerequisite checks on host.
  for cmd in git docker; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
      echo "ERROR: Required command '${cmd}' not found on host." >&2
      exit 1
    fi
  done
  if ! docker compose version >/dev/null 2>&1; then
    echo "ERROR: 'docker compose' plugin is required on host." >&2
    exit 1
  fi
  if ! docker info >/dev/null 2>&1; then
    echo "ERROR: Cannot talk to Docker daemon. Is Docker running and accessible?" >&2
    exit 1
  fi

  mkdir -p "$LOG_DIR"
  LOG_FILE="${LOG_DIR}/${SAFE_BRANCH}-${TIMESTAMP}.log"

  trap cleanup EXIT
  trap on_signal INT TERM

  {
    printf 'Sekke remote-check log\n'
    printf 'Started : %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    printf 'Branch  : %s\n' "$BRANCH"
    printf 'WorkDir : %s\n' "$WORK_DIR"
    printf 'Run ID  : %s\n' "$RUN_ID"
    printf 'Node    : %s\n' "$NODE_IMAGE"
    printf 'Postgres: %s\n' "$POSTGRES_IMAGE"
  } >"$LOG_FILE"

  printf 'Starting Sekke remote-check for branch "%s" (run %s)\n' "$BRANCH" "$RUN_ID"
  printf 'Log file: %s\n' "$LOG_FILE"

  run_step "git sync" step_git_sync
  if [[ "$LAST_STEP_OK" -ne 1 ]]; then
    print_summary | tee -a "$LOG_FILE"
    exit 1
  fi

  COMMIT_INFO="$(git -C "$WORK_DIR" log -1 --oneline)"

  run_step "npm ci" step_npm_ci
  local npm_ci_ok="$LAST_STEP_OK"

  if [[ "$npm_ci_ok" -eq 1 ]]; then
    run_step "lint" step_lint
    run_step "typecheck" step_typecheck
    run_step "db setup (postgres:17 + migrate/seed)" step_db_setup
    if [[ "$LAST_STEP_OK" -eq 1 ]]; then
      run_step "tests (unit + db)" step_tests
    else
      skip_step "tests (unit + db)" "db setup failed"
    fi
    # Release throwaway Postgres early to free RAM before the production and Docker builds.
    docker rm -f "$PG_CONTAINER" >/dev/null 2>&1 || true
    run_step "build" step_build
  else
    skip_step "lint" "npm ci failed"
    skip_step "typecheck" "npm ci failed"
    skip_step "db setup (postgres:17 + migrate/seed)" "npm ci failed"
    skip_step "tests (unit + db)" "npm ci failed"
    skip_step "build" "npm ci failed"
  fi

  run_step "compose default + ports" step_compose_default
  run_step "compose behind-proxy + ports" step_compose_behind_proxy
  run_step "docker build (builder)" step_docker_build_builder
  if [[ "$LAST_STEP_OK" -eq 1 ]]; then
    run_step "docker build (runner)" step_docker_build_runner
  else
    skip_step "docker build (runner)" "builder target failed"
  fi

  print_summary | tee -a "$LOG_FILE"

  if [[ "${#FAILED_STEPS[@]}" -gt 0 ]]; then
    exit 1
  fi
}

main "$@"
