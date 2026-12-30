import { Schema } from 'effect'

// Public configuration and the data shared by the admin browser and Web Function.
export const clientId = '575248173796-i0hm2scd90m3vjmnq96b43smop6tm4n7.apps.googleusercontent.com'
export const sessionUrl = '/api/admin/session'
export const articlesUrl = '/api/admin/articles'
export const Session = Schema.Struct({
  email: Schema.String,
  name: Schema.NullOr(Schema.String),
  picture: Schema.NullOr(Schema.String),
})
export type Session = typeof Session.Type
export const ArticleRow = Schema.Struct({
  title: Schema.String,
  path: Schema.String,
  date: Schema.String,
  draft: Schema.Boolean,
})
