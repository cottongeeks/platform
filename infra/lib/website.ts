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
import type { Construct } from 'constructs'

// Only the admin stack needs the versioned Lambda package bucket.
type Site = { subdomain: 'www' | 'til' } | { subdomain: 'admin'; adminBucket: s3.IBucket }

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
    const config = {
      domainNames: [host, ...aliases],
      certificate,
      minimumProtocolVersion: cf.SecurityPolicyProtocol.TLS_V1_2_2021,
      httpVersion: cf.HttpVersion.HTTP2_AND_3,
    }
    const distribution =
      site.subdomain === 'admin'
        ? this.adminDistribution(config, host, site.adminBucket)
        : this.staticDistribution(config)

    const target = dns.RecordTarget.fromAlias(new CloudFrontTarget(distribution))
    const siteRecord = new dns.ARecord(this, 'IPv4', { zone, recordName: host, target })
    if (site.subdomain === 'www') {
      const apex = new dns.ARecord(this, 'Apex', { zone, target })
      // Retain the imported live records if the stack is removed.
      siteRecord.applyRemovalPolicy(RemovalPolicy.RETAIN)
      apex.applyRemovalPolicy(RemovalPolicy.RETAIN)
    }

    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId })
    // CloudFormation rolls this back with the stack if a deployment fails.
    new CfnOutput(this, 'DeploymentDigest', {
      value: new CfnParameter(this, 'DeploymentHash', { type: 'String' }).valueAsString,
    })
  }

  private staticDistribution(config: Omit<cf.DistributionProps, 'defaultBehavior'>) {
    const bucket = new s3.Bucket(this, 'Site', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
    })
    new CfnOutput(this, 'ProductionBucket', { value: bucket.bucketName })

    // Astro's file build emits /articles.html for /articles. Leave assets and RSS alone.
    const routes = new cf.Function(this, 'Routes', {
      runtime: cf.FunctionRuntime.JS_2_0,
      code: cf.FunctionCode.fromFile({
        filePath: join(import.meta.dirname, '../functions/viewer-request.js'),
      }),
    })
    return new cf.Distribution(this, 'Website', {
      ...config,
      defaultRootObject: 'index.html',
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
  }

  private adminDistribution(
    config: Omit<cf.DistributionProps, 'defaultBehavior'>,
    host: string,
    adminBucket: s3.IBucket,
  ) {
    const admin = new lambda.WebFunction(this, 'Admin', {
      code: lambda.WebFunctionCode.fromBucket(
        adminBucket,
        'admin.zip',
        new CfnParameter(this, 'AdminCodeVersion', { type: 'String' }).valueAsString,
      ),
      runtime: lambda.WebFunctionRuntime.NODEJS_24_X,
      entryPoint: 'index.mjs',
      defaultEndpointAuth: lambda.WebFunctionAuthType.IAM_AUTH,
      environment: {
        NODE_ENV: 'production',
        ADMIN_ORIGIN: `https://${host}`,
        ADMIN_SESSION_SECRET_PARAMETER: '/cottongeeks/admin/session-secret',
        ADMIN_AGENT_TOKEN_SHA256_PARAMETER: '/cottongeeks/admin/agent-api-token-sha256',
      },
    })
    // Only the operator stack can change the permissions CI attaches to this role.
    if (!iam.Role.isRole(admin.role)) throw new Error('Expected a CDK-managed admin role')
    admin.role.addManagedPolicy(
      iam.ManagedPolicy.fromManagedPolicyName(this, 'SessionRead', 'CottongeeksAdminSessionRead'),
    )
    // Web Functions require always-amz-auth, unlike ordinary Lambda Function URLs.
    const control = new cf.FunctionUrlOriginAccessControl(this, 'AdminAccess', {
      signing: cf.Signing.SIGV4_ALWAYS_AMZ_AUTH,
    })
    const adminOrigin = new HttpOrigin(admin.endpoint.domainName, {
      originAccessControlId: control.originAccessControlId,
    })
    const adminRequests = new cf.OriginRequestPolicy(this, 'AdminRequests', {
      cookieBehavior: cf.OriginRequestCookieBehavior.allowList('cg_admin_session'),
      headerBehavior: cf.OriginRequestHeaderBehavior.allowList(
        'Origin',
        'Content-Type',
        'X-Admin-Token',
      ),
    })
    const distribution = new cf.Distribution(this, 'Website', {
      ...config,
      defaultBehavior: {
        origin: adminOrigin,
        viewerProtocolPolicy: cf.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cf.CachePolicy.CACHING_DISABLED,
        allowedMethods: cf.AllowedMethods.ALLOW_ALL,
        originRequestPolicy: adminRequests,
      },
    })
    admin.endpoint.grants.invoke(
      new iam.ServicePrincipal('cloudfront.amazonaws.com', {
        conditions: { StringEquals: { 'aws:SourceArn': distribution.distributionArn } },
      }),
    )
    return distribution
  }
}
