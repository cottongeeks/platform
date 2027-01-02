import {
  App,
  BootstraplessSynthesizer,
  CfnOutput,
  Duration,
  LegacyStackSynthesizer,
  Stack,
} from 'aws-cdk-lib'
import * as s3 from 'aws-cdk-lib/aws-s3'
import { Website } from '../lib/website.ts'

const app = new App()
const env = { region: 'us-east-1' } // CloudFront certificates must be in this region.
// Stage the Web Function ZIP before deploying admin. Static publishers
// have no access to this bucket.
const code = new Stack(app, 'CottongeeksAdminCode', {
  env,
  synthesizer: new BootstraplessSynthesizer(),
})
const adminBucket = new s3.Bucket(code, 'Packages', {
  versioned: true,
  blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
  enforceSSL: true,
  // A failed release can make a live version noncurrent. Only successful
  // deployments mark older packages as safe for lifecycle expiration.
  lifecycleRules: [
    {
      tagFilters: { retired: 'true' },
      noncurrentVersionExpiration: Duration.days(30),
      noncurrentVersionsToRetain: 3,
    },
  ],
})
new CfnOutput(code, 'BucketName', { value: adminBucket.bucketName })

// Site stacks have no CDK assets. Deploy directly with the operator's credentials.
new Website(app, 'CottongeeksAdmin', {
  site: { subdomain: 'admin', adminBucket },
  env,
  synthesizer: new LegacyStackSynthesizer(),
})

new Website(app, 'CottongeeksProduction', {
  site: { subdomain: 'www' },
  env,
  synthesizer: new LegacyStackSynthesizer(),
})

new Website(app, 'CottongeeksTil', {
  site: { subdomain: 'til' },
  env,
  synthesizer: new LegacyStackSynthesizer(),
})
