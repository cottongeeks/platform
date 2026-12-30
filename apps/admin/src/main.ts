import { createServer } from 'node:http'
import { NodeHttpServer, NodeRuntime } from '@effect/platform-node'
import { Config, Layer } from 'effect'
import { HttpRouter } from 'effect/http'
import { AdminRoutes } from './server.ts'

// Lambda Web Functions supply host:port at startup. Locally run beside Astro.
const [host, port] = process.env.AWS_LAMBDA_HTTP_ENDPOINT?.split(':') ?? []
const Server =
  host && port
    ? NodeHttpServer.layer(createServer, { host, port: Number(port) })
    : NodeHttpServer.layerConfig(createServer, {
        host: Config.String('HOST').pipe(Config.withDefault('localhost')),
        port: Config.Port('PORT').pipe(Config.withDefault(3000)),
      })

HttpRouter.serve(AdminRoutes).pipe(Layer.provide(Server), Layer.launch, NodeRuntime.runMain)
