import { App, BootstraplessSynthesizer } from 'aws-cdk-lib'
import { Website } from '../lib/website.ts'

new Website(new App(), 'CottongeeksProduction', {
  env: { region: 'us-east-1' }, // CloudFront certificates must be in this region.
  synthesizer: new BootstraplessSynthesizer(),
})
