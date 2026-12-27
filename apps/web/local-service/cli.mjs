#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  defaultLogPath,
  prepareLocalServiceConfig,
} from '../src/lib/local-folder/service-config.ts'
import { listenLocalEditorServer } from './server.mjs'

const LABEL = `org.doocs.md.local`
const cliPath = fileURLToPath(import.meta.url)
const serviceDir = path.dirname(cliPath)
const repoRoot = path.resolve(serviceDir, `../../..`)
const command = process.argv[2] || `start`

function plistPath() {
  return path.join(os.homedir(), `Library`, `LaunchAgents`, `${LABEL}.plist`)
}

function xmlEscape(value) {
  return value
    .replaceAll(`&`, `&amp;`)
    .replaceAll(`<`, `&lt;`)
    .replaceAll(`>`, `&gt;`)
}

export function renderLaunchdPlist({
  nodePath,
  cliFile,
  workingDirectory,
  logPath,
  pathEnv,
}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(nodePath)}</string>
    <string>${xmlEscape(cliFile)}</string>
    <string>start</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${xmlEscape(workingDirectory)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${xmlEscape(logPath)}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(logPath)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${xmlEscape(pathEnv)}</string>
  </dict>
</dict>
</plist>
`
}

function run(commandName, args, options = {}) {
  const result = spawnSync(commandName, args, { stdio: `inherit`, ...options })
  if (result.status !== 0)
    process.exit(result.status ?? 1)
}

function uid() {
  return String(process.getuid?.() ?? ``)
}

function launchctl(args) {
  run(`launchctl`, args)
}

async function startService() {
  const config = prepareLocalServiceConfig()
  const app = await listenLocalEditorServer()
  console.log(`doocs/md local editor: http://127.0.0.1:${app.port}/`)
  console.log(`Articles folder: ${config.articlesDir}`)
}

function installService() {
  if (process.platform !== `darwin`) {
    console.error(`Automatic login startup is only available on macOS. Use "start" to run the service in the foreground.`)
    process.exit(1)
  }

  console.log(`Installing dependencies...`)
  run(`npx`, [`pnpm@12.30.1`, `install`], { cwd: repoRoot })

  console.log(`Building the editor...`)
  run(`npx`, [`pnpm@12.30.1`, `--filter`, `@md/web`, `build:local`], { cwd: repoRoot })

  const config = prepareLocalServiceConfig()
  const logPath = defaultLogPath()
  fs.mkdirSync(path.dirname(logPath), { recursive: true })
  fs.mkdirSync(path.dirname(plistPath()), { recursive: true })

  const nodePath = fs.realpathSync(process.execPath)
  const plist = renderLaunchdPlist({
    nodePath,
    cliFile: cliPath,
    workingDirectory: repoRoot,
    logPath,
    pathEnv: `${path.dirname(nodePath)}:/usr/bin:/bin`,
  })
  fs.writeFileSync(plistPath(), plist)

  spawnSync(`launchctl`, [`bootout`, `gui/${uid()}/${LABEL}`], { stdio: `ignore` })
  launchctl([`bootstrap`, `gui/${uid()}`, plistPath()])
  launchctl([`enable`, `gui/${uid()}/${LABEL}`])
  launchctl([`kickstart`, `-k`, `gui/${uid()}/${LABEL}`])

  console.log(`Installed. The editor is at http://127.0.0.1:${config.port}/`)
  console.log(`Articles folder: ${config.articlesDir}`)
  console.log(`Logs: ${logPath}`)
}

function stopService() {
  launchctl([`bootout`, `gui/${uid()}/${LABEL}`])
}

function restartService() {
  launchctl([`kickstart`, `-k`, `gui/${uid()}/${LABEL}`])
}

function showLogs() {
  const logPath = defaultLogPath()
  if (!fs.existsSync(logPath)) {
    console.log(`No log file yet: ${logPath}`)
    return
  }
  run(`tail`, [`-n`, `80`, logPath])
}

function uninstallService() {
  spawnSync(`launchctl`, [`bootout`, `gui/${uid()}/${LABEL}`], { stdio: `ignore` })
  if (fs.existsSync(plistPath()))
    fs.unlinkSync(plistPath())
  console.log(`Removed the login service. Your articles folder was left in place.`)
}

function showStatus() {
  const config = prepareLocalServiceConfig()
  console.log(`URL: http://127.0.0.1:${config.port}/`)
  console.log(`Articles folder: ${config.articlesDir}`)
  console.log(`launchd plist: ${plistPath()}`)
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === cliPath

if (isDirectRun) {
  if (command === `start`) {
    await startService()
  }
  else if (command === `install`) {
    installService()
  }
  else if (command === `stop`) {
    stopService()
  }
  else if (command === `restart`) {
    restartService()
  }
  else if (command === `logs`) {
    showLogs()
  }
  else if (command === `uninstall`) {
    uninstallService()
  }
  else if (command === `status`) {
    showStatus()
  }
  else {
    console.log(`Usage: md-local <install|start|stop|restart|logs|status|uninstall>`)
    process.exit(1)
  }
}
