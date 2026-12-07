#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
source_branch=$(git branch --show-current)
case "$source_branch" in
  ''|main|dev) echo 'Run release:dev from a committed feature/fix branch.' >&2; exit 1 ;;
esac
[[ -z $(git status --porcelain) ]] || { echo 'Commit local changes before releasing.' >&2; exit 1; }
if [[ -n ${MAJUNGMUL_SSH_KEY:-} && ! -f $MAJUNGMUL_SSH_KEY ]]; then
  echo 'MAJUNGMUL_SSH_KEY does not point to a file.' >&2; exit 1
fi
source_commit=$(git rev-parse HEAD)
git fetch origin
git show-ref --verify --quiet refs/heads/dev || { echo 'Create a local dev tracking origin/dev first.' >&2; exit 1; }
git merge-base --is-ancestor dev origin/dev || {
  echo 'Local dev contains unpublished/diverging commits. Reconcile them before releasing.' >&2; exit 1;
}
merge_started=false
cleanup() {
  status=$?
  trap - EXIT
  if "$merge_started" && git rev-parse -q --verify MERGE_HEAD >/dev/null; then
    git merge --abort || { echo 'Merge needs manual recovery; the working tree was preserved.' >&2; exit "$status"; }
  fi
  if [[ $(git branch --show-current) != "$source_branch" ]]; then
    git switch "$source_branch" || { echo 'Could not return to the source branch; changes were preserved.' >&2; exit 1; }
  fi
  exit "$status"
}
trap cleanup EXIT
git switch dev
git merge --ff-only origin/dev
merge_started=true
git merge --no-ff --no-commit "$source_commit"
# Validate the integrated local tree BEFORE committing/pushing dev.
npm run verify:dev
git diff --quiet || { echo 'Validation changed tracked files; inspect them before releasing.' >&2; exit 1; }
verified_tree=$(git write-tree)
if git rev-parse -q --verify MERGE_HEAD >/dev/null; then
  git commit -m "Merge $source_branch into dev"
fi
merge_started=false
[[ $(git rev-parse "$source_branch") == "$source_commit" ]] || {
  echo 'Source branch changed during validation; review the new commit before releasing.' >&2; exit 1;
}
git push origin "$source_branch"
git push origin dev
# The deploy script reuses only checks for this exact tree in this invocation.
MAJUNGMUL_VERIFIED_TREE="$verified_tree" bash deploy/ec2/deploy.sh dev
