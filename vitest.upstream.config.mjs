// 对着装进来的上游源码运行它自带的、不需要浏览器 DOM 的测试：升级依赖后确认语法和增删改行为没有变。
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const root = fileURLToPath(new URL('./node_modules/document-comments/', import.meta.url))
// 需要 happy-dom 的测试没有安装对应环境，跳过。
const include = readdirSync(`${root}test`).filter(name => name.endsWith('.test.ts') && !readFileSync(`${root}test/${name}`, 'utf8').includes('@vitest-environment happy-dom')).map(name => `test/${name}`)

export default defineConfig({
  root,
  resolve: { alias: { obsidian: `${root}test/obsidian-mock.ts` } },
  test: { include, exclude: [], server: { deps: { inline: [/document-comments/] } } },
})
