import { describe, expect, it } from 'vitest'
import { renderLaunchdPlist } from '../../../local-service/cli.mjs'

describe(`renderLaunchdPlist`, () => {
  it(`uses absolute node and script paths and restarts the service`, () => {
    const plist = renderLaunchdPlist({
      nodePath: `/opt/homebrew/bin/node`,
      cliFile: `/Users/me/Projects/md/apps/web/local-service/cli.mjs`,
      workingDirectory: `/Users/me/Projects/md`,
      logPath: `/Users/me/Library/Logs/doocs-md-local.log`,
      pathEnv: `/opt/homebrew/bin:/usr/bin:/bin`,
    })

    expect(plist).toContain(`/opt/homebrew/bin/node`)
    expect(plist).toContain(`/Users/me/Projects/md/apps/web/local-service/cli.mjs`)
    expect(plist).toContain(`<key>KeepAlive</key>`)
    expect(plist).toContain(`<key>RunAtLoad</key>`)
    expect(plist).not.toContain(`zsh`)
    expect(plist).not.toContain(`bash`)
  })
})
