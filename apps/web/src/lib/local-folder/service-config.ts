import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'

export const DEFAULT_LOCAL_PORT = 8800
export const DEFAULT_ARTICLES_DIRNAME = path.join(`Projects`, `articles`)

export interface LocalServiceConfig {
  articlesDir: string
  port: number
}

export function defaultArticlesDir(home = os.homedir()): string {
  return path.join(home, DEFAULT_ARTICLES_DIRNAME)
}

export function defaultConfigPath(home = os.homedir(), platform = process.platform): string {
  if (process.env.MD_LOCAL_CONFIG?.trim())
    return path.resolve(process.env.MD_LOCAL_CONFIG.trim())
  if (platform === `darwin`)
    return path.join(home, `Library`, `Application Support`, `doocs-md`, `local-service.json`)
  return path.join(home, `.config`, `doocs-md`, `local-service.json`)
}

export function defaultLogPath(home = os.homedir(), platform = process.platform): string {
  if (platform === `darwin`)
    return path.join(home, `Library`, `Logs`, `doocs-md-local.log`)
  return path.join(home, `.config`, `doocs-md`, `local-service.log`)
}

export function ensureArticlesDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  return fs.realpathSync(dir)
}

export function loadLocalServiceConfig(
  configPath = defaultConfigPath(),
  home = os.homedir(),
): LocalServiceConfig {
  const fallback: LocalServiceConfig = {
    articlesDir: defaultArticlesDir(home),
    port: DEFAULT_LOCAL_PORT,
  }

  try {
    const raw = JSON.parse(fs.readFileSync(configPath, `utf8`)) as Partial<LocalServiceConfig>
    return {
      articlesDir: typeof raw.articlesDir === `string` && raw.articlesDir.trim()
        ? path.resolve(raw.articlesDir.trim())
        : fallback.articlesDir,
      port: Number.isInteger(raw.port) && Number(raw.port) > 0 ? Number(raw.port) : fallback.port,
    }
  }
  catch {
    return fallback
  }
}

export function saveLocalServiceConfig(
  config: LocalServiceConfig,
  configPath = defaultConfigPath(),
): void {
  fs.mkdirSync(path.dirname(configPath), { recursive: true })
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, `utf8`)
}

export function prepareLocalServiceConfig(
  configPath = defaultConfigPath(),
  home = os.homedir(),
): LocalServiceConfig {
  const config = loadLocalServiceConfig(configPath, home)
  config.articlesDir = ensureArticlesDir(config.articlesDir)
  saveLocalServiceConfig(config, configPath)
  return config
}
