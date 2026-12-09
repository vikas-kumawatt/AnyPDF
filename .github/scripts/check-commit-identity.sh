#!/usr/bin/env bash
# Fails if any commit in a range has an author or committer email at a blocked domain.
# AnyPDF is a personal project: the owner's work identity must never appear in its history
# (Development.md §13, P0-06).
#
# Usage: check-commit-identity.sh <base> <head>
#   <base> may be empty or all zeros (new branch); the range is then every commit in <head>
#   that is not on origin/main (or, failing that, every commit reachable from <head>).
# Local use, before pushing:  .github/scripts/check-commit-identity.sh origin/main HEAD
set -euo pipefail

BLOCKED_DOMAIN="${BLOCKED_DOMAIN:-neolytix.com}"
base="${1:-}"
head="${2:-HEAD}"

if [[ -z "$base" || "$base" =~ ^0+$ ]] || ! git cat-file -e "${base}^{commit}" 2>/dev/null; then
  if git rev-parse --verify --quiet origin/main >/dev/null && [[ "$(git rev-parse "$head")" != "$(git rev-parse origin/main)" ]]; then
    range=("$head" --not origin/main)
    echo "Checking commits in $head that are not on origin/main."
  else
    range=("$head")
    echo "No usable base commit: checking every commit reachable from $head."
  fi
else
  range=("$base..$head")
  echo "Checking commits in $base..$head."
fi

count=$(git rev-list --count "${range[@]}")
echo "$count commit(s) to check."

domain_re="@${BLOCKED_DOMAIN//./\\.}>?\$"
bad=0
while IFS=$'\t' read -r sha author_email committer_email; do
  if [[ "${author_email,,}" =~ $domain_re ]]; then
    echo "::error::Commit ${sha:0:12} has an author email at @${BLOCKED_DOMAIN}."
    bad=1
  fi
  if [[ "${committer_email,,}" =~ $domain_re ]]; then
    echo "::error::Commit ${sha:0:12} has a committer email at @${BLOCKED_DOMAIN}."
    bad=1
  fi
done < <(git log --format='%H%x09%ae%x09%ce' "${range[@]}")

if [[ "$bad" -ne 0 ]]; then
  cat <<HINT

A work identity must not appear in this repository's history (Development.md §13).
Fix it in your clone, then rewrite the offending commits on your branch and force-push it:

  git config --local user.name  "<your name>"
  git config --local user.email "<id>+<username>@users.noreply.github.com"
  git rebase -r <base> --exec 'git commit --amend --no-edit --reset-author'
  git push --force-with-lease

Never rewrite main or someone else's branch; ask the owner instead.
HINT
  exit 1
fi
echo "OK: no author or committer email at @${BLOCKED_DOMAIN}."
