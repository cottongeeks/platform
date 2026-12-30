import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Script } from 'node:vm'
import { App, BootstraplessSynthesizer } from 'aws-cdk-lib'
import { Template } from 'aws-cdk-lib/assertions'
import { Website } from '../lib/website.ts'

const template = Template.fromStack(
  new Website(new App(), 'TestBeta', {
    stage: 'beta',
    env: { region: 'us-east-1' },
    synthesizer: new BootstraplessSynthesizer(),
  }),
)

await test('beta stays private at the origin and out of search results', () => {
  template.resourceCountIs('AWS::Route53::RecordSet', 2)
  template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
    ResponseHeadersPolicyConfig: {
      CustomHeadersConfig: { Items: [{ Header: 'X-Robots-Tag', Value: 'noindex' }] },
    },
  })
  for (const Type of ['A', 'AAAA']) {
    template.hasResourceProperties('AWS::Route53::RecordSet', {
      Name: 'beta.cottongeeks.com.',
      Type,
    })
  }
  template.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: { Aliases: ['beta.cottongeeks.com'] },
  })
  template.hasResourceProperties('AWS::S3::Bucket', {
    PublicAccessBlockConfiguration: {
      BlockPublicAcls: true,
      BlockPublicPolicy: true,
      IgnorePublicAcls: true,
      RestrictPublicBuckets: true,
    },
  })
})

await test('production serves both names with the five-minute cache and no beta headers', () => {
  const production = Template.fromStack(
    new Website(new App(), 'TestProduction', {
      stage: 'production',
      env: { region: 'us-east-1' },
      synthesizer: new BootstraplessSynthesizer(),
    }),
  )
  production.resourceCountIs('AWS::CloudFront::ResponseHeadersPolicy', 0)
  production.hasResourceProperties('AWS::CloudFront::CachePolicy', {
    CachePolicyConfig: { MinTTL: 1, DefaultTTL: 300, MaxTTL: 300 },
  })
  production.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: {
      Aliases: ['www.cottongeeks.com', 'cottongeeks.com'],
      DefaultCacheBehavior: {
        ViewerProtocolPolicy: 'redirect-to-https',
        FunctionAssociations: [{ EventType: 'viewer-request' }],
      },
    },
  })
  for (const Name of ['www.cottongeeks.com.', 'cottongeeks.com.']) {
    production.hasResourceProperties('AWS::Route53::RecordSet', { Name, Type: 'A' })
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
    ['beta.cottongeeks.com', '/articles/', 'https://beta.cottongeeks.com/articles'],
  ] as const) {
    const response = route(host, path)
    assert.equal(response.statusCode, 301)
    assert.equal(response.headers.location?.value, location)
  }
  for (const path of ['/', '/rss.xml', '/_astro/app.123.js', '/articles.html']) {
    assert.equal(route(www, path).uri, path)
  }
  assert.equal(route(www, '/articles/one').uri, '/articles/one.html')
})

await test('only the platform main branch can assume the publishing role', () => {
  template.hasResourceProperties('AWS::IAM::Role', {
    AssumeRolePolicyDocument: {
      Statement: [
        {
          Action: 'sts:AssumeRoleWithWebIdentity',
          Condition: {
            StringEquals: {
              'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
              'token.actions.githubusercontent.com:sub':
                'repo:cottongeeks@199888681/platform@1518189453:ref:refs/heads/main',
            },
          },
        },
      ],
    },
  })
})
