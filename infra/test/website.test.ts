import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Script } from 'node:vm'
import { App, LegacyStackSynthesizer, Stack } from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { Bucket } from 'aws-cdk-lib/aws-s3'
import { Website } from '../lib/website.ts'

const app = new App()
const env = { region: 'us-east-1' }
const adminBucket = new Bucket(new Stack(app, 'Code', { env }), 'Packages', { versioned: true })
const admin = Template.fromStack(
  new Website(app, 'TestAdmin', {
    env,
    site: { subdomain: 'admin', adminBucket },
    synthesizer: new LegacyStackSynthesizer(),
  }),
)
const template = Template.fromStack(
  new Website(new App(), 'TestProduction', {
    env,
    site: { subdomain: 'www' },
    synthesizer: new LegacyStackSynthesizer(),
  }),
)
const til = Template.fromStack(
  new Website(new App(), 'TestTil', {
    env,
    site: { subdomain: 'til' },
    synthesizer: new LegacyStackSynthesizer(),
  }),
)

await test('TIL serves its own bucket without the apex or admin origin', () => {
  til.resourceCountIs('AWS::S3::Bucket', 1)
  til.resourceCountIs('AWS::Lambda::WebFunction', 0)
  til.resourceCountIs('AWS::Route53::RecordSet', 1)
  til.hasResourceProperties('AWS::Route53::RecordSet', { Name: 'til.cottongeeks.com.', Type: 'A' })
  til.hasResourceProperties('AWS::CertificateManager::Certificate', {
    DomainName: 'til.cottongeeks.com',
  })
  til.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: {
      Aliases: ['til.cottongeeks.com'],
      Origins: [{ S3OriginConfig: Match.anyValue(), OriginAccessControlId: Match.anyValue() }],
      CacheBehaviors: Match.absent(),
      DefaultCacheBehavior: { FunctionAssociations: [{ EventType: 'viewer-request' }] },
    },
  })
})

await test('admin sends every path to its private, uncached Web Function', () => {
  admin.resourceCountIs('AWS::S3::Bucket', 1)
  admin.resourceCountIs('AWS::SecretsManager::Secret', 0)
  admin.hasResourceProperties('AWS::Route53::RecordSet', {
    Name: 'admin.cottongeeks.com.',
    Type: 'A',
  })
  admin.hasResourceProperties('AWS::CertificateManager::Certificate', {
    DomainName: 'admin.cottongeeks.com',
  })
  admin.hasResourceProperties('AWS::Lambda::WebFunctionEndpoint', { AuthType: 'IamAuth' })
  admin.hasResourceProperties('AWS::Lambda::WebFunctionRevision', {
    BuildConfig: {
      CodeConfig: { S3Object: { Key: 'admin.zip', VersionId: { Ref: 'AdminCodeVersion' } } },
    },
    ServiceConfig: {
      EnvironmentVariables: {
        ADMIN_ORIGIN: 'https://admin.cottongeeks.com',
        ADMIN_SESSION_SECRET: Match.absent(),
        ADMIN_SESSION_SECRET_PARAMETER: '/cottongeeks/admin/session-secret',
        ADMIN_AGENT_TOKEN_SHA256_PARAMETER: '/cottongeeks/admin/agent-api-token-sha256',
        BACKEND_FUNCTION: Match.anyValue(),
        GITHUB_PRIVATE_KEY_PARAMETER: Match.absent(),
        LINKPREVIEW_API_KEY_PARAMETER: Match.absent(),
      },
    },
  })
  admin.hasResourceProperties('AWS::Lambda::ResourcePolicy', {
    PolicyDocument: {
      Statement: [
        {
          Action: 'lambda:InvokeWebFunctionEndpoint',
          Principal: { Service: 'cloudfront.amazonaws.com' },
          Condition: { StringEquals: { 'aws:SourceArn': Match.anyValue() } },
        },
      ],
    },
  })
  admin.hasResourceProperties('AWS::CloudFront::OriginAccessControl', {
    OriginAccessControlConfig: {
      OriginAccessControlOriginType: 'lambda',
      SigningBehavior: 'always-amz-auth',
    },
  })
  admin.hasResourceProperties('AWS::CloudFront::OriginRequestPolicy', {
    OriginRequestPolicyConfig: {
      CookiesConfig: { Cookies: ['cg_admin_session'] },
      HeadersConfig: { Headers: ['Origin', 'Content-Type', 'X-Admin-Token'] },
    },
  })
  admin.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: {
      Aliases: ['admin.cottongeeks.com'],
      Origins: [
        {
          CustomOriginConfig: { OriginProtocolPolicy: 'https-only' },
          OriginAccessControlId: Match.anyValue(),
        },
      ],
      DefaultRootObject: Match.absent(),
      CacheBehaviors: Match.absent(),
      DefaultCacheBehavior: {
        ViewerProtocolPolicy: 'redirect-to-https',
        FunctionAssociations: Match.absent(),
        OriginRequestPolicyId: Match.anyValue(),
        CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
        AllowedMethods: Match.arrayWith(['POST', 'DELETE']),
      },
    },
  })
})

await test('both origins stay private', () => {
  for (const site of [template, til])
    site.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    })
})

await test('production serves both names with the five-minute cache', () => {
  template.resourceCountIs('AWS::Lambda::WebFunction', 0)
  template.resourceCountIs('AWS::CloudFront::ResponseHeadersPolicy', 0)
  template.hasResourceProperties('AWS::CloudFront::CachePolicy', {
    CachePolicyConfig: { MinTTL: 1, DefaultTTL: 300, MaxTTL: 300 },
  })
  template.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: {
      Enabled: true,
      Aliases: ['www.cottongeeks.com', 'cottongeeks.com'],
      Origins: [{ S3OriginConfig: Match.anyValue(), OriginAccessControlId: Match.anyValue() }],
      CacheBehaviors: Match.absent(),
      DefaultCacheBehavior: {
        ViewerProtocolPolicy: 'redirect-to-https',
        FunctionAssociations: [{ EventType: 'viewer-request' }],
      },
    },
  })
  for (const Name of ['www.cottongeeks.com.', 'cottongeeks.com.']) {
    template.hasResourceProperties('AWS::Route53::RecordSet', { Name, Type: 'A' })
  }
})

await test('the viewer redirects the apex before trimming slashes and rewrites only clean URLs', () => {
  // Evaluate the same standalone handler that CloudFront receives, without module exports.
  const code = readFileSync(new URL('../functions/viewer-request.js', import.meta.url), 'utf8')
  const handler = new Script(`${code}\nhandler(event)`)
  const route = (host: string, uri: string) => {
    const request = { uri, headers: { host: { value: host } }, querystring: { q: { value: '1' } } }
    return handler.runInNewContext({ event: { request } }) as {
      statusCode?: number
      headers: { location?: { value: string } }
      uri?: string
    }
  }
  const www = 'www.cottongeeks.com'
  for (const [host, path, location] of [
    ['cottongeeks.com', '/', 'https://www.cottongeeks.com/'],
    ['cottongeeks.com', '/articles/', 'https://www.cottongeeks.com/articles/'],
    [www, '/articles/', '/articles'],
    [www, '//example.org/', '/example.org'],
  ] as const) {
    const response = route(host, path)
    assert.equal(response.statusCode, 301)
    assert.equal(response.headers.location?.value, location)
  }
  for (const path of ['/', '/rss.xml', '/_astro/app.123.js', '/articles.html']) {
    assert.equal(route(www, path).uri, path)
  }
  for (const path of ['/admin', '/admin/x', '/api/admin/session']) {
    assert.equal(route(www, path).uri, `${path}.html`)
  }
  assert.equal(route(www, '/articles/one').uri, '/articles/one.html')
  assert.equal(route('til.cottongeeks.com', '/archive/2025-02').uri, '/archive/2025-02.html')
})

await test('only the private backend reads staged uploads and GitHub credentials', () => {
  admin.resourceCountIs('AWS::Lambda::Url', 0)
  admin.hasResourceProperties('AWS::Lambda::Function', {
    Code: { S3Key: 'backend.zip', S3ObjectVersion: { Ref: 'BackendCodeVersion' } },
    Environment: {
      Variables: {
        GITHUB_APP_ID: Match.stringLikeRegexp('^[1-9][0-9]*$'),
        GITHUB_INSTALLATION_ID: Match.stringLikeRegexp('^[1-9][0-9]*$'),
        GITHUB_PRIVATE_KEY_PARAMETER: '/cottongeeks/backend/github-private-key',
        LINKPREVIEW_API_KEY_PARAMETER: '/cottongeeks/backend/linkpreview-api-key',
        UPLOAD_BUCKET: Match.anyValue(),
      },
    },
  })
  admin.hasResourceProperties('AWS::IAM::Policy', {
    Roles: [{ Ref: Match.stringLikeRegexp('^BackendServiceRole') }],
    PolicyDocument: {
      Statement: Match.arrayWith([
        Match.objectLike({ Action: 'ssm:GetParameter', Effect: 'Allow' }),
      ]),
    },
  })
  assert.doesNotMatch(JSON.stringify(admin.toJSON()), /secretsmanager:/i)
  admin.hasResourceProperties('AWS::S3::Bucket', {
    LifecycleConfiguration: { Rules: [{ ExpirationInDays: 1, Status: 'Enabled' }] },
    PublicAccessBlockConfiguration: { BlockPublicPolicy: true, BlockPublicAcls: true },
    CorsConfiguration: {
      CorsRules: [{ AllowedMethods: ['PUT'], AllowedOrigins: ['https://admin.cottongeeks.com'] }],
    },
  })
  admin.hasResourceProperties('AWS::IAM::Policy', {
    Roles: [{ Ref: Match.stringLikeRegexp('^AdminServiceRole') }],
    PolicyDocument: { Statement: [{ Action: 'lambda:InvokeFunction' }] },
  })
  til.resourceCountIs('AWS::IAM::Role', 0)
  template.resourceCountIs('AWS::IAM::Role', 0)
  admin.resourceCountIs('AWS::IAM::Role', 2)
  admin.hasResourceProperties('AWS::IAM::Role', {
    AssumeRolePolicyDocument: {
      Statement: [{ Action: 'sts:AssumeRole', Principal: { Service: 'lambda.amazonaws.com' } }],
    },
  })
})
