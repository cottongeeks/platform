#!/usr/bin/env bash
set -euo pipefail

if [[ ${GITHUB_ACTIONS:-} == true ]]; then
  main=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq '.object.sha')
  if [[ "$main" != "$GITHUB_SHA" ]]; then
    echo 'Skipping superseded TIL build.'
    exit 0
  fi
fi

dist=apps/til/dist
test -s "$dist/index.html" && test -s "$dist/archive.html" || exit 1

# Hash paths and bytes, not timestamps or a list of source directories. This also
# catches shared renderer, dependency and design changes that affect the output.
digest=$(find "$dist" -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256 | shasum -a 256 | cut -d' ' -f1)
previous=$(aws s3api list-objects-v2 --bucket "$BUCKET" --prefix _deploy/ --query 'Contents[0].Key' --output text)
if [[ "$previous" == "_deploy/$digest" ]]; then
  echo 'TIL build unchanged.'
  exit 0
fi

# Invalidate the marker before changing pages so even a revert after a partial
# upload retries the sync. Leave old hashed assets available to cached pages.
aws s3 sync "$dist/_astro/" "s3://$BUCKET/_astro/"
if [[ "$previous" == _deploy/* ]]; then
  aws s3api delete-object --bucket "$BUCKET" --key "$previous"
fi
aws s3 sync "$dist/" "s3://$BUCKET/" --exclude '_astro/*' --delete
aws s3api put-object --bucket "$BUCKET" --key "_deploy/$digest" >/dev/null
