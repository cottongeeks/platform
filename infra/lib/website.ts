import { join } from 'node:path'
import {
  CfnOutput,
  CfnParameter,
  Duration,
  RemovalPolicy,
  Stack,
  type StackProps,
} from 'aws-cdk-lib'
import * as acm from 'aws-cdk-lib/aws-certificatemanager'
import * as cf from 'aws-cdk-lib/aws-cloudfront'
import { HttpOrigin, S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import * as dns from 'aws-cdk-lib/aws-route53'
import { CloudFrontTarget } from 'aws-cdk-lib/aws-route53-targets'
import * as s3 from 'aws-cdk-lib/aws-s3'
import { CfnSecret } from 'aws-cdk-lib/aws-secretsmanager'
import type { Construct } from 'constructs'

// Each hostname has its own stack and publisher. Only www serves the apex and admin.
type Site = { subdomain: 'www'; adminBucket: s3.IBucket } | { subdomain: 'til' }

export class Website extends Stack {
  constructor(scope: Construct, id: string, { site, ...props }: StackProps & { site: Site }) {
    super(scope, id, props)
    const zone = dns.HostedZone.fromHostedZoneAttributes(this, 'Zone', {
      zoneName: 'cottongeeks.com',
      hostedZoneId: 'Z07496652FG4K4CSB6N7M',
    })
    const host = `${site.subdomain}.${zone.zoneName}`
    const aliases = site.subdomain === 'www' ? [zone.zoneName] : []
    const certificate = new acm.Certificate(this, 'Certificate', {
      domainName: host,
      subjectAlternativeNames: aliases.length ? aliases : undefined,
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
      domainNames: [host, ...aliases],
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

    if (site.subdomain === 'www') {
      const secret = new CfnSecret(this, 'AdminSessionSecret', {
        // Match the deployment role's stack-specific Secrets Manager permission.
        name: `${this.stackName}-AdminSessionSecret`,
        generateSecretString: { passwordLength: 64, excludePunctuation: true },
      })
      const admin = new lambda.WebFunction(this, 'Admin', {
        code: lambda.WebFunctionCode.fromBucket(
          site.adminBucket,
          'admin.zip',
          new CfnParameter(this, 'AdminCodeVersion', { type: 'String' }).valueAsString,
        ),
        runtime: lambda.WebFunctionRuntime.NODEJS_24_X,
        entryPoint: 'index.mjs',
        defaultEndpointAuth: lambda.WebFunctionAuthType.IAM_AUTH,
        environment: {
          NODE_ENV: 'production',
          ADMIN_ORIGIN: `https://${host}`,
          ADMIN_SESSION_SECRET: `{{resolve:secretsmanager:${secret.ref}}}`,
        },
      })
      // Web Functions require always-amz-auth, unlike ordinary Lambda Function URLs.
      const control = new cf.FunctionUrlOriginAccessControl(this, 'AdminAccess', {
        signing: cf.Signing.SIGV4_ALWAYS_AMZ_AUTH,
      })
      const adminOrigin = new HttpOrigin(admin.endpoint.domainName, {
        originAccessControlId: control.originAccessControlId,
      })
      const adminRequests = new cf.OriginRequestPolicy(this, 'AdminRequests', {
        cookieBehavior: cf.OriginRequestCookieBehavior.allowList('cg_admin_session'),
        headerBehavior: cf.OriginRequestHeaderBehavior.allowList('Origin', 'Content-Type'),
      })
      for (const path of ['/admin', '/admin/*', '/api/admin/*']) {
        distribution.addBehavior(path, adminOrigin, {
          viewerProtocolPolicy: cf.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: cf.CachePolicy.CACHING_DISABLED,
          allowedMethods: cf.AllowedMethods.ALLOW_ALL,
          originRequestPolicy: adminRequests,
          functionAssociations: [
            { eventType: cf.FunctionEventType.VIEWER_REQUEST, function: routes },
          ],
        })
      }
      admin.endpoint.grants.invoke(
        new iam.ServicePrincipal('cloudfront.amazonaws.com', {
          conditions: { StringEquals: { 'aws:SourceArn': distribution.distributionArn } },
        }),
      )
    }

    const target = dns.RecordTarget.fromAlias(new CloudFrontTarget(distribution))
    const siteRecord = new dns.ARecord(this, 'IPv4', { zone, recordName: host, target })
    if (site.subdomain === 'www') {
      const apex = new dns.ARecord(this, 'Apex', { zone, target })
      // Retain the imported live records if the stack is removed.
      siteRecord.applyRemovalPolicy(RemovalPolicy.RETAIN)
      apex.applyRemovalPolicy(RemovalPolicy.RETAIN)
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
    new CfnOutput(this, 'ProductionBucket', { value: bucket.bucketName })
    new CfnOutput(this, 'PublisherArn', { value: publisher.roleArn })
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId })
    // CloudFormation rolls this back with the stack if a deployment fails.
    new CfnOutput(this, 'DeploymentDigest', {
      value: new CfnParameter(this, 'DeploymentHash', { type: 'String' }).valueAsString,
    })
  }
}
