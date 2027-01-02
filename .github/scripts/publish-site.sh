#!/usr/bin/env bash
set -euo pipefail

case ${1:-} in
  website) listing=articles.html ;;
  til) listing=archive.html ;;
  *) echo 'Usage: publish-site.sh website|til' >&2; exit 1 ;;
esac
dist=apps/$1/dist

if [[ ${GITHUB_ACTIONS:-} == true ]]; then
  main=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq '.object.sha')
  if [[ "$main" != "$GITHUB_SHA" ]]; then
    echo "Skipping superseded $1 build."
    exit 0
  fi
fi

test -s "$dist/index.html" && test -s "$dist/$listing" || exit 1

# Hash paths and bytes, not timestamps or a list of source directories. This also
# catches shared renderer, dependency and design changes that affect the output.
digest=$(find "$dist" -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256 | shasum -a 256 | cut -d' ' -f1)
previous=$(aws s3api list-objects-v2 --bucket "$BUCKET" --prefix _deploy/ --query 'Contents[0].Key' --output text)
if [[ "$previous" == "_deploy/$digest" ]]; then
  echo "$1 build unchanged."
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
