import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ArticleFrontmatter } from '@cottongeeks/content'
import { frontmatterBlock, frontmatterYaml } from '@cottongeeks/content/frontmatter'
import { Config, Effect, Schema } from 'effect'
import { parse } from 'yaml'

// Read live Markdown locally and the bundled snapshot in the Web Function.
const articlesDir = Config.String('ARTICLES_DIR').pipe(
  Config.withDefault(import.meta.env.DEV ? '../website/src/content/articles' : 'articles'),
)

// Every article's frontmatter, drafts included, newest first, read on each call
// so the list shows the files as they are now.
export const listArticles = Effect.gen(function* () {
  const dir = yield* articlesDir
  const files = (yield* Effect.promise(() => readdir(dir))).filter(file => file.endsWith('.md'))
  const articles = yield* Effect.forEach(files, file =>
    Effect.promise(() => readFile(join(dir, file), 'utf8')).pipe(
      Effect.flatMap(source =>
        Effect.try(
          () => parse(frontmatterBlock.exec(source)?.[1] ?? '', frontmatterYaml) as unknown,
        ),
      ),
      Effect.flatMap(Schema.decodeUnknownEffect(ArticleFrontmatter)),
    ),
  )
  return articles.toSorted((a, b) => b.date.getTime() - a.date.getTime())
})
