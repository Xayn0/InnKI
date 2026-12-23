#!/usr/bin/env bash
# Asks every part of InnKI whether it works, the way the app does, and prints a list of those that
# do not. Prints nothing when all is well. Tries for a few minutes before it calls something down.
#
# Reads SITE_URL, API_URL, SUPABASE_URL and SUPABASE_ANON_KEY. All of them are public.
set -uo pipefail

PAUSES_S=(0 30 60 90)

declare -A PARTS=(
  [site]="The site does not load ($SITE_URL)"
  [api]="The API does not answer ($API_URL/api/health)"
  [models]="The API offers no AI model ($API_URL/api/models)"
  [sign_in]="Supabase does not answer: nobody can sign in"
  [database]="Supabase does not answer: documents are neither loaded nor saved"
)

fetch() {
  curl --silent --show-error --fail --location --max-time 15 "$@"
}

# The page alone proves little: it stays blank when its script is missing.
check_site() {
  local page
  page=$(fetch "$SITE_URL") &&
    [[ $page =~ src=\"/InnKI/(assets/[^\"]+\.js)\" ]] &&
    fetch --output /dev/null "$SITE_URL${BASH_REMATCH[1]}"
}

check_api() {
  fetch "$API_URL/api/health" | jq --exit-status '.status == "ok"'
}

check_models() {
  fetch "$API_URL/api/models" | jq --exit-status 'any(.models[]; .available)'
}

check_sign_in() {
  fetch --header "apikey: $SUPABASE_ANON_KEY" "$SUPABASE_URL/auth/v1/health"
}

# "Permission denied" (42501) is the right answer to a visitor, and only the database gives it.
check_database() {
  curl --silent --show-error --max-time 15 --header "apikey: $SUPABASE_ANON_KEY" \
    "$SUPABASE_URL/rest/v1/plans" | jq --exit-status '.code == "42501"'
}

down=(site api models sign_in database)
for pause in "${PAUSES_S[@]}"; do
  sleep "$pause"
  still_down=()
  for part in "${down[@]}"; do
    # The log of the workflow shows what went wrong. The output is for the list only.
    "check_$part" >&2 || still_down+=("$part")
  done
  down=("${still_down[@]}")
  if ((${#down[@]} == 0)); then
    exit
  fi
  echo "No good answer yet: ${down[*]}" >&2
done

for part in "${down[@]}"; do
  echo "- ${PARTS[$part]}"
done
