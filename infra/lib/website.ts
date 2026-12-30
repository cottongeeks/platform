import { join } from 'node:path'
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib'
import * as acm from 'aws-cdk-lib/aws-certificatemanager'
import * as cf from 'aws-cdk-lib/aws-cloudfront'
import { S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as dns from 'aws-cdk-lib/aws-route53'
import { CloudFrontTarget } from 'aws-cdk-lib/aws-route53-targets'
import * as s3 from 'aws-cdk-lib/aws-s3'
import type { Construct } from 'constructs'

// Separate buckets, certificates and publishing roles for the two sites.
export class Website extends Stack {
  constructor(
    scope: Construct,
    id: string,
    { stage, ...props }: StackProps & { stage: 'beta' | 'production' },
  ) {
    super(scope, id, props)
    const production = stage === 'production'
    const zone = dns.HostedZone.fromHostedZoneAttributes(this, 'Zone', {
      zoneName: 'cottongeeks.com',
      hostedZoneId: 'Z07496652FG4K4CSB6N7M',
    })
    const host = `${production ? 'www' : 'beta'}.${zone.zoneName}`
    const certificate = new acm.Certificate(this, 'Certificate', {
      domainName: host,
      subjectAlternativeNames: production ? [zone.zoneName] : undefined,
      validation: acm.CertificateValidation.fromDns(zone),
    })
    const bucket = new s3.Bucket(this, 'Site', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
    })

    // Astro's file build emits /articles.html for /articles. Leave assets and RSS alone.
    const routes = new cf.Function(this, 'Routes', {
      runtime: cf.FunctionRuntime.JS_2_0,
      code: cf.FunctionCode.fromFile({
        filePath: join(import.meta.dirname, '../functions/viewer-request.js'),
      }),
    })
    const distribution = new cf.Distribution(this, 'Website', {
      domainNames: production ? [host, zone.zoneName] : [host],
      certificate,
      minimumProtocolVersion: cf.SecurityPolicyProtocol.TLS_V1_2_2021,
      defaultRootObject: 'index.html',
      httpVersion: cf.HttpVersion.HTTP2_AND_3,
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cf.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        functionAssociations: [
          { eventType: cf.FunctionEventType.VIEWER_REQUEST, function: routes },
        ],
        cachePolicy: new cf.CachePolicy(this, production ? 'ProductionCache' : 'BetaCache', {
          minTtl: Duration.seconds(production ? 1 : 0),
          defaultTtl: Duration.minutes(production ? 5 : 1),
          maxTtl: Duration.minutes(5),
          enableAcceptEncodingGzip: true,
          enableAcceptEncodingBrotli: true,
        }),
        responseHeadersPolicy: production
          ? undefined
          : new cf.ResponseHeadersPolicy(this, 'NoIndex', {
              customHeadersBehavior: {
                customHeaders: [{ header: 'X-Robots-Tag', value: 'noindex', override: true }],
              },
            }),
      },
      // A private S3 origin returns 403 for missing objects without ListBucket.
      errorResponses: [403, 404].map(httpStatus => ({
        httpStatus,
        responseHttpStatus: 404,
        responsePagePath: '/404.html',
        ttl: Duration.seconds(5),
      })),
    })
    const alias = {
      zone,
      recordName: host,
      target: dns.RecordTarget.fromAlias(new CloudFrontTarget(distribution)),
    }
    const siteRecord = new dns.ARecord(this, 'IPv4', alias)
    if (production) {
      const apex = new dns.ARecord(this, 'Apex', { zone, target: alias.target })
      // Retain the imported live records if the stack is removed.
      siteRecord.applyRemovalPolicy(RemovalPolicy.RETAIN)
      apex.applyRemovalPolicy(RemovalPolicy.RETAIN)
    } else {
      new dns.AaaaRecord(this, 'IPv6', alias)
    }

    // GitHub's immutable subject includes both owner and repository IDs.
    const issuer = 'token.actions.githubusercontent.com'
    const publisher = new iam.Role(this, 'Publisher', {
      assumedBy: new iam.FederatedPrincipal(
        `arn:aws:iam::${this.account}:oidc-provider/${issuer}`,
        {
          StringEquals: {
            [`${issuer}:aud`]: 'sts.amazonaws.com',
            [`${issuer}:sub`]: 'repo:cottongeeks@199888681/platform@1518189453:ref:refs/heads/main',
          },
        },
        'sts:AssumeRoleWithWebIdentity',
      ),
    })
    publisher.addToPrincipalPolicy(
      new iam.PolicyStatement({ actions: ['s3:ListBucket'], resources: [bucket.bucketArn] }),
    )
    publisher.addToPrincipalPolicy(
      new iam.PolicyStatement({
        actions: ['s3:PutObject', 's3:DeleteObject'],
        resources: [bucket.arnForObjects('*')],
      }),
    )
    new CfnOutput(this, production ? 'ProductionBucket' : 'BetaBucket', {
      value: bucket.bucketName,
    })
    new CfnOutput(this, 'PublisherArn', { value: publisher.roleArn })
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId })
  }
}
