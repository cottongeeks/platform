#!/usr/bin/env bash
set -euo pipefail

export AWS_REGION=us-east-1
export AWS_DEFAULT_REGION=$AWS_REGION

deploy() {
  local name=$1
  shift
  aws cloudformation deploy --stack-name "$name" --template-file "cdk.out/$name.template.json" \
    --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset "$@"
}

# Bootstrap only the new site. CI subsequently compares each stack independently.
til_digest=$(shasum -a 256 cdk.out/CottongeeksTil.template.json | cut -d' ' -f1)
if [[ ${1:-} == --til ]]; then
  exec cdk deploy --app cdk.out CottongeeksTil --exclusively --parameters "DeploymentHash=$til_digest"
fi

digest=$(shasum -a 256 cdk.out/Cottongeeks{AdminCode,Production}.template.json \
  ../apps/admin/dist/admin.zip | shasum -a 256 | cut -d' ' -f1)
if [[ ${1:-} == --check || ${GITHUB_ACTIONS:-} == true ]]; then
  # Recheck under the workflow lock in case a retry reused an earlier comparison.
  outputs() {
    aws cloudformation describe-stacks --stack-name "$1" --query 'Stacks[0].Outputs' --output json | \
      jq -e 'map({key: .OutputKey, value: .OutputValue}) | from_entries'
  }
  production=$(outputs CottongeeksProduction)
  til=$(outputs CottongeeksTil)
  deployed=$(jq -er .DeploymentDigest <<< "$production")
  til_deployed=$(jq -er .DeploymentDigest <<< "$til")
  if [[ ${1:-} == --check ]]; then
    jq -er '"production_bucket=" + (.ProductionBucket // error("Missing website bucket"))' <<< "$production"
    jq -er '"til_bucket=" + (.ProductionBucket // error("Missing TIL bucket"))' <<< "$til"
    if [[ "$deployed" == "$digest" && "$til_deployed" == "$til_digest" ]]; then
      echo 'changed=false'
    else
      echo 'changed=true'
    fi
    exit 0
  fi
  if [[ "$til_deployed" != "$til_digest" ]]; then
    deploy CottongeeksTil --parameter-overrides "DeploymentHash=$til_digest"
  fi
  if [[ "$deployed" == "$digest" ]]; then exit 0; fi
fi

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
