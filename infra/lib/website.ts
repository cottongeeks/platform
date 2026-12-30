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

// The static site and its GitHub Actions publisher.
export class Website extends Stack {
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props)
    const zone = dns.HostedZone.fromHostedZoneAttributes(this, 'Zone', {
      zoneName: 'cottongeeks.com',
      hostedZoneId: 'Z07496652FG4K4CSB6N7M',
    })
    const host = `www.${zone.zoneName}`
    const certificate = new acm.Certificate(this, 'Certificate', {
      domainName: host,
      subjectAlternativeNames: [zone.zoneName],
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
      domainNames: [host, zone.zoneName],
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
        cachePolicy: new cf.CachePolicy(this, 'ProductionCache', {
          minTtl: Duration.seconds(1),
          defaultTtl: Duration.minutes(5),
          maxTtl: Duration.minutes(5),
          enableAcceptEncodingGzip: true,
          enableAcceptEncodingBrotli: true,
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
    const target = dns.RecordTarget.fromAlias(new CloudFrontTarget(distribution))
    const siteRecord = new dns.ARecord(this, 'IPv4', { zone, recordName: host, target })
    const apex = new dns.ARecord(this, 'Apex', { zone, target })
    // Retain the imported live records if the stack is removed.
    siteRecord.applyRemovalPolicy(RemovalPolicy.RETAIN)
    apex.applyRemovalPolicy(RemovalPolicy.RETAIN)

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
    new CfnOutput(this, 'ProductionBucket', { value: bucket.bucketName })
    new CfnOutput(this, 'PublisherArn', { value: publisher.roleArn })
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId })
  }
}
