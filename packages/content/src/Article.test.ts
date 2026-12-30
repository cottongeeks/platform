import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ArticleFrontmatter, articlePath, formatArticleDate } from '@cottongeeks/content'
import { frontmatterBlock, frontmatterYaml } from '@cottongeeks/content/frontmatter'
import { Schema } from 'effect'
import { parse } from 'yaml'

await test('article links and labels use the same UTC day for YAML and quoted dates', () => {
  for (const date of ['2025-01-01', '"2024-12-31T23:15:00-02:00"']) {
    const markdown = `---
title: New year
slug: new-year
date: ${date}
draft: false
description: A test article.
---
`
    const article = Schema.decodeUnknownSync(ArticleFrontmatter)(
      parse(frontmatterBlock.exec(markdown)?.[1] ?? '', frontmatterYaml),
    )
    assert.equal(articlePath(article), '/articles/2025-01-01-new-year')
    assert.equal(formatArticleDate(article.date), 'January 1, 2025')
  }
})
