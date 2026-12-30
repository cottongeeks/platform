import { Schema } from 'effect'

// Public configuration and the data shared by the admin browser and Web Function.
export const clientId = '575248173796-i0hm2scd90m3vjmnq96b43smop6tm4n7.apps.googleusercontent.com'
export const sessionUrl = '/api/session'
export const articlesUrl = '/api/articles'
export const Session = Schema.Struct({
  email: Schema.String,
  name: Schema.NullOr(Schema.String),
  picture: Schema.NullOr(Schema.String),
})
export type Session = typeof Session.Type
export const Viewer = Schema.Union([Session, Schema.Struct({ agent: Schema.Literal(true) })])
export const ArticleRow = Schema.Struct({
  title: Schema.String,
  url: Schema.String,
  date: Schema.String,
  draft: Schema.Boolean,
})
