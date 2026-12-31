import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm'
import { Config, Effect, Exit } from 'effect'

const ssm = new SSMClient({})

// Share only validated values within a Lambda process. Retry failures on the next request.
export const cachedKey = <A>(setting: string, decode: (secret: string) => A | undefined) => {
  const readKey = Effect.gen(function* () {
    const name = yield* Config.String(setting)
    const { Parameter } = yield* Effect.tryPromise(signal =>
      ssm.send(new GetParameterCommand({ Name: name, WithDecryption: true }), {
        abortSignal: signal,
      }),
    )
    const key =
      Parameter?.Type === 'SecureString' ? decode(Parameter.Value?.trim() ?? '') : undefined
    if (!key) return yield* Effect.fail('Invalid credential')
    return key
  })
  return Effect.runSync(
    Effect.cachedWithTTL(readKey, exit => (Exit.isSuccess(exit) ? '60 seconds' : 0)),
  ).pipe(Effect.catch(() => Effect.logError(`${setting} unavailable`).pipe(Effect.as(undefined))))
}
