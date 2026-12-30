import { App, BootstraplessSynthesizer } from 'aws-cdk-lib'
import { Website } from '../lib/website.ts'

const app = new App()
for (const stage of ['beta', 'production'] as const) {
  new Website(app, stage === 'beta' ? 'CottongeeksBeta' : 'CottongeeksProduction', {
    stage,
    env: { region: 'us-east-1' }, // CloudFront certificates must be in this region.
    synthesizer: new BootstraplessSynthesizer(),
  })
}
