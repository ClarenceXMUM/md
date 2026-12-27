import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  defaultArticlesDir,
  loadLocalServiceConfig,
  prepareLocalServiceConfig,
  saveLocalServiceConfig,
} from './service-config'

const tempDirs: string[] = []

async function makeTempHome(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), `md-local-home-`))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => fsp.rm(dir, { recursive: true, force: true })))
})

describe(`local service config`, () => {
  it(`defaults to ~/Projects/articles and creates the folder`, async () => {
    const home = await makeTempHome()
    const configPath = path.join(home, `config.json`)
    const config = prepareLocalServiceConfig(configPath, home)

    expect(config.articlesDir).toBe(fs.realpathSync(defaultArticlesDir(home)))
    expect(fs.statSync(config.articlesDir).isDirectory()).toBe(true)
    expect(config.port).toBe(8800)
  })

  it(`remembers a folder chosen later`, async () => {
    const home = await makeTempHome()
    const configPath = path.join(home, `config.json`)
    const custom = path.join(home, `notes`)
    fs.mkdirSync(custom)
    saveLocalServiceConfig({ articlesDir: custom, port: 8800 }, configPath)

    expect(loadLocalServiceConfig(configPath, home).articlesDir).toBe(custom)
  })
})
