import { test } from 'node:test'
import { App, BootstraplessSynthesizer } from 'aws-cdk-lib'
import { Template } from 'aws-cdk-lib/assertions'
import { BetaSite } from '../lib/beta-site.ts'

const template = Template.fromStack(
  new BetaSite(new App(), 'TestBeta', {
    env: { region: 'us-east-1' },
    synthesizer: new BootstraplessSynthesizer(),
  }),
)

await test('only beta points to the new distribution and the origin stays private', () => {
  template.resourceCountIs('AWS::Route53::RecordSet', 2)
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
