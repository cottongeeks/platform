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

static_digest() {
  shasum -a 256 "cdk.out/$1.template.json" | cut -d' ' -f1
}

# Bootstrap only the selected site. CI subsequently compares each stack independently.
site=''
case ${1:-} in
  --production) site=CottongeeksProduction ;;
  --til) site=CottongeeksTil ;;
  --admin|--check|'') ;;
  *) echo "Unknown deployment target: $1" >&2; exit 1 ;;
esac
if [[ -n $site ]]; then
  digest=$(static_digest "$site")
  exec cdk deploy --app cdk.out "$site" --exclusively --parameters "DeploymentHash=$digest"
fi

admin_digest=$(shasum -a 256 cdk.out/Cottongeeks{AdminCode,Admin}.template.json \
  ../apps/admin/dist/admin.zip ../services/backend/dist/backend.zip | shasum -a 256 | cut -d' ' -f1)
if [[ ${1:-} != --admin ]]; then
  production_digest=$(static_digest CottongeeksProduction)
  til_digest=$(static_digest CottongeeksTil)
  # Recheck under the workflow lock in case a retry reused an earlier comparison.
  outputs() {
    aws cloudformation describe-stacks --stack-name "$1" --query 'Stacks[0].Outputs' --output json | \
      jq -e 'map({key: .OutputKey, value: .OutputValue}) | from_entries'
  }
  production=$(outputs CottongeeksProduction)
  til=$(outputs CottongeeksTil)
  production_deployed=$(jq -er .DeploymentDigest <<< "$production")
  til_deployed=$(jq -er .DeploymentDigest <<< "$til")
  admin_deployed=$(outputs CottongeeksAdmin | jq -er .DeploymentDigest)
  if [[ ${1:-} == --check ]]; then
    jq -er '"production_bucket=" + (.ProductionBucket // error("Missing website bucket"))' <<< "$production"
    jq -er '"til_bucket=" + (.ProductionBucket // error("Missing TIL bucket"))' <<< "$til"
    if [[ "$production_deployed" == "$production_digest" && "$til_deployed" == "$til_digest" &&
          "$admin_deployed" == "$admin_digest" ]]; then
      echo 'changed=false'
    else
      echo 'changed=true'
    fi
    exit 0
  fi
  if [[ "$til_deployed" != "$til_digest" ]]; then
    deploy CottongeeksTil --parameter-overrides "DeploymentHash=$til_digest"
  fi
  if [[ "$production_deployed" != "$production_digest" ]]; then
    deploy CottongeeksProduction --parameter-overrides "DeploymentHash=$production_digest"
  fi
  if [[ "$admin_deployed" == "$admin_digest" ]]; then exit 0; fi
fi

# The Web Function must be able to fetch the exact ZIP before creating a revision.
deploy CottongeeksAdminCode
bucket=$(aws cloudformation describe-stacks --stack-name CottongeeksAdminCode \
  --query 'Stacks[0].Outputs[?OutputKey==`BucketName`].OutputValue | [0]' --output text)
upload() {
  local version
  version=$(aws s3api put-object --bucket "$bucket" --key "${1##*/}" --body "$1" \
    --query VersionId --output text) || return 1
  if [[ -z "$version" || "$version" == None || "$version" == null ]]; then
    echo "Missing S3 version for $1. Check bucket versioning." >&2
    return 1
  fi
  echo "$version"
}
version=$(upload ../apps/admin/dist/admin.zip)
backend=$(upload ../services/backend/dist/backend.zip)
if [[ ${1:-} == --admin ]]; then
  exec cdk deploy --app cdk.out CottongeeksAdmin --exclusively --require-approval never \
    --parameters "AdminCodeVersion=$version" --parameters "BackendCodeVersion=$backend" --parameters "DeploymentHash=$admin_digest"
fi
deploy CottongeeksAdmin --parameter-overrides "AdminCodeVersion=$version" "BackendCodeVersion=$backend" "DeploymentHash=$admin_digest"
