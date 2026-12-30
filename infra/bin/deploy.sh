#!/usr/bin/env bash
set -euo pipefail

export AWS_REGION=us-east-1
export AWS_DEFAULT_REGION=$AWS_REGION

# Compare the actual deployment inputs, including transitive dependency changes.
digest=$(shasum -a 256 cdk.out/Cottongeeks{AdminCode,Production}.template.json \
  ../apps/admin/dist/admin.zip | shasum -a 256 | cut -d' ' -f1)
if [[ ${1:-} == --check || ${GITHUB_ACTIONS:-} == true ]]; then
  # Recheck under the workflow lock in case a retry reused an earlier comparison.
  deployed=$(aws cloudformation describe-stacks --stack-name CottongeeksProduction \
    --query 'Stacks[0].Outputs[?OutputKey==`DeploymentDigest`].OutputValue | [0]' --output text)
  if [[ "$deployed" == "$digest" ]]; then
    echo 'changed=false'
    exit 0
  fi
  if [[ ${1:-} == --check ]]; then
    echo 'changed=true'
    exit 0
  fi
fi

deploy() {
  local name=$1
  shift
  aws cloudformation deploy --stack-name "$name" --template-file "cdk.out/$name.template.json" \
    --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset "$@"
}

# The Web Function must be able to fetch the exact ZIP before creating a revision.
deploy CottongeeksAdminCode
bucket=$(aws cloudformation describe-stacks --stack-name CottongeeksAdminCode \
  --query 'Stacks[0].Outputs[?OutputKey==`BucketName`].OutputValue | [0]' --output text)
version=$(aws s3api put-object --bucket "$bucket" --key admin.zip --body ../apps/admin/dist/admin.zip \
  --query VersionId --output text)
if [[ -z "$version" || "$version" == None || "$version" == null ]]; then
  echo 'S3 did not return an admin package version. Check bucket versioning.' >&2
  exit 1
fi
deploy CottongeeksProduction --parameter-overrides "AdminCodeVersion=$version" "DeploymentHash=$digest"
