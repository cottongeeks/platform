import { App, BootstraplessSynthesizer } from 'aws-cdk-lib'
import { BetaSite } from '../lib/beta-site.ts'

const app = new App()
new BetaSite(app, 'CottongeeksBeta', {
  env: { region: 'us-east-1' }, // CloudFront certificates must be in this region.
  synthesizer: new BootstraplessSynthesizer(),
})
