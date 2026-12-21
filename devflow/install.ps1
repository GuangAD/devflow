[CmdletBinding()]
param(
  [string]$Source = "",
  [string]$HomeDir = $env:USERPROFILE,
  [string]$PiHome = "",
  [string]$CodexHome = "",
  [string[]]$Targets = @("codex", "pi"),
  [switch]$Verify,
  [switch]$Uninstall,
  [switch]$Force,
  [switch]$SkipCodexRegister
)

$ErrorActionPreference = "Stop"

$source = if ($Source) { [System.IO.Path]::GetFullPath($Source) } else { [System.IO.Path]::GetFullPath($PSScriptRoot) }
if (-not (Test-Path -LiteralPath (Join-Path $source "core\skills") -PathType Container)) {
  $nestedSource = Join-Path $source "devflow"
  if (Test-Path -LiteralPath (Join-Path $nestedSource "core\skills") -PathType Container) {
    $source = $nestedSource
  }
}
$homeDir = [System.IO.Path]::GetFullPath($HomeDir)
$piHome = if ($PiHome) { [System.IO.Path]::GetFullPath($PiHome) } else { Join-Path $homeDir ".pi" }
$codexHome = if ($CodexHome) { [System.IO.Path]::GetFullPath($CodexHome) } else { Join-Path $homeDir ".codex" }
$Targets = @($Targets | ForEach-Object { $_ -split "," } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$coreSkills = Join-Path $source "core\skills"
$extensionSource = Join-Path $source "extensions\context-meter.ts"
$codexAdapterSource = Join-Path $source "codex"
$codexAdapterFiles = @("context-usage.mjs", "context-hook.mjs", "context-mcp.mjs")
$sharedSkills = Join-Path $homeDir ".agents\skills"
$piExtensions = Join-Path $piHome "agent\extensions"
$piExtension = Join-Path $piExtensions "devflow-context-meter.ts"
$codexAdapterDest = Join-Path $codexHome "devflow"
$codexMarker = Join-Path $codexAdapterDest ".managed_by_devflow"
$codexHooksFile = Join-Path $codexHome "hooks.json"
$codexHookEvents = @("SessionStart", "UserPromptSubmit", "PostToolUse", "Stop")
$marker = "managed_by: devflow"
$failures = @()
$skippedSkills = @()
$skippedCodex = $false
$skippedCodexHooks = $false
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
$nodePath = if ($nodeCommand) { $nodeCommand.Source } else { $null }

function Test-Source {
  if (-not (Test-Path -LiteralPath $coreSkills -PathType Container)) {
    throw "Source core skills not found: $coreSkills"
  }
  if ($Targets -contains "pi" -and -not (Test-Path -LiteralPath $extensionSource -PathType Leaf)) {
    throw "Source pi extension not found: $extensionSource"
  }
  if ($Targets -contains "codex") {
    foreach ($file in $codexAdapterFiles) {
      $path = Join-Path $codexAdapterSource $file
      if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Source codex adapter not found: $path"
      }
    }
  }
}

function Get-SkillDirs {
  Get-ChildItem -LiteralPath $coreSkills -Directory | Sort-Object Name
}

function Install-SharedSkills {
  New-Item -ItemType Directory -Path $sharedSkills -Force | Out-Null
  foreach ($skill in Get-SkillDirs) {
    $destination = Join-Path $sharedSkills $skill.Name
    $destinationFile = Join-Path $destination "SKILL.md"
    $managed = (Test-Path -LiteralPath $destinationFile -PathType Leaf) -and ((Get-Content -LiteralPath $destinationFile -TotalCount 8) -contains $marker)
    if ((Test-Path -LiteralPath $destination) -and -not ($managed -or $Force)) {
      Write-Warning "Skipping unmanaged skill: $destination (use -Force to replace)"
      $script:skippedSkills += $skill.Name
      continue
    }
    if (Test-Path -LiteralPath $destination -PathType Container) {
      Remove-Item -LiteralPath $destination -Recurse -Force
    }
    Copy-Item -LiteralPath $skill.FullName -Destination $destination -Recurse -Force
    Write-Host "installed skill: $destination"
  }
}

function Install-PiExtension {
  New-Item -ItemType Directory -Path $piExtensions -Force | Out-Null
  Copy-Item -LiteralPath $extensionSource -Destination $piExtension -Force
  Write-Host "installed pi extension: $piExtension"
}

function Uninstall-SharedSkills {
  if (-not (Test-Path -LiteralPath $sharedSkills -PathType Container)) { return }
  foreach ($skill in Get-SkillDirs) {
    $destination = Join-Path $sharedSkills $skill.Name
    if (-not (Test-Path -LiteralPath $destination -PathType Container)) { continue }
    $managedFile = Join-Path $destination "SKILL.md"
    $managed = $managedFile -and (Test-Path -LiteralPath $managedFile) -and ((Get-Content -LiteralPath $managedFile -TotalCount 8) -contains $marker)
    if ($managed -or $Force) {
      Remove-Item -LiteralPath $destination -Recurse -Force
      Write-Host "removed skill: $destination"
    } else {
      Write-Warning "Kept unmanaged skill: $destination"
    }
  }
}

function Uninstall-PiExtension {
  if (Test-Path -LiteralPath $piExtension -PathType Leaf) {
    Remove-Item -LiteralPath $piExtension -Force
    Write-Host "removed pi extension: $piExtension"
  }
}

function Get-CodexHookCommand {
  if (-not $nodePath) { return $null }
  $hookScript = Join-Path $codexAdapterDest "context-hook.mjs"
  # Keep command name node unquoted: PowerShell cannot call a quoted executable without &.
  return ('node "{0}"' -f $hookScript)
}

function Test-DevflowHookHandler($handler) {
  if ($null -eq $handler -or $null -eq $handler.command -or $handler.type -ne "command") { return $false }
  $hookScript = Join-Path $codexAdapterDest "context-hook.mjs"
  return ($handler.command.IndexOf($hookScript, [System.StringComparison]::OrdinalIgnoreCase) -ge 0)
}

function Read-CodexHooksRoot {
  if (-not (Test-Path -LiteralPath $codexHooksFile -PathType Leaf)) {
    return [pscustomobject]@{ hooks = [pscustomobject]@{} }
  }
  $raw = Get-Content -LiteralPath $codexHooksFile -Raw
  if ([string]::IsNullOrWhiteSpace($raw)) {
    return [pscustomobject]@{ hooks = [pscustomobject]@{} }
  }
  $parsed = $raw | ConvertFrom-Json
  if ($null -eq $parsed) {
    return [pscustomobject]@{ hooks = [pscustomobject]@{} }
  }
  if (-not (@($parsed.PSObject.Properties.Name) -contains "hooks") -or $null -eq $parsed.hooks) {
    $parsed | Add-Member -NotePropertyName hooks -NotePropertyValue ([pscustomobject]@{}) -Force
  }
  return $parsed
}

function Write-CodexHooksRoot($root) {
  $json = $root | ConvertTo-Json -Depth 20
  $hooksDir = Split-Path -Parent $codexHooksFile
  New-Item -ItemType Directory -Path $hooksDir -Force | Out-Null
  [System.IO.File]::WriteAllText($codexHooksFile, $json, (New-Object System.Text.UTF8Encoding($false)))
}

function Install-CodexHooks {
  if (-not (Get-CodexHookCommand)) {
    Write-Warning "node not found; Codex context hooks not installed"
    $script:skippedCodexHooks = $true
    return
  }
  $hookCommand = Get-CodexHookCommand
  try {
    $root = Read-CodexHooksRoot
  } catch {
    Write-Warning "Skipping invalid Codex hooks.json: $codexHooksFile ($($_.Exception.Message))"
    $script:skippedCodexHooks = $true
    return
  }
  foreach ($eventName in $codexHookEvents) {
    $propertyNames = @($root.hooks.PSObject.Properties.Name)
    $existing = @()
    if ($propertyNames -contains $eventName) { $existing = @($root.hooks.$eventName) }
    $hasDevflow = $false
    foreach ($group in $existing) {
      foreach ($handler in @($group.hooks)) {
        if (Test-DevflowHookHandler $handler) { $hasDevflow = $true; $handler.command = $hookCommand }
      }
    }
    if (-not $hasDevflow) {
      $entry = [pscustomobject]@{
        hooks = @([pscustomobject]@{ type = "command"; command = $hookCommand; timeout = 10 })
      }
      $existing = @($existing + $entry)
    }
    if ($propertyNames -contains $eventName) {
      $root.hooks.$eventName = $existing
    } else {
      $root.hooks | Add-Member -NotePropertyName $eventName -NotePropertyValue $existing -Force
    }
  }
  Write-CodexHooksRoot $root
  Write-Host "installed codex hooks: $codexHooksFile"
}

function Uninstall-CodexHooks {
  if (-not (Test-Path -LiteralPath $codexHooksFile -PathType Leaf)) { return }
  try {
    $root = Read-CodexHooksRoot
  } catch {
    Write-Warning "Kept invalid Codex hooks.json: $codexHooksFile ($($_.Exception.Message))"
    return
  }
  foreach ($eventName in $codexHookEvents) {
    if (-not (@($root.hooks.PSObject.Properties.Name) -contains $eventName)) { continue }
    $keptGroups = @()
    foreach ($group in @($root.hooks.$eventName)) {
      $keptHandlers = @()
      foreach ($handler in @($group.hooks)) {
        if (-not (Test-DevflowHookHandler $handler)) { $keptHandlers += $handler }
      }
      if ($keptHandlers.Count -gt 0) {
        if ($keptHandlers.Count -ne @($group.hooks).Count) { $group.hooks = $keptHandlers }
        $keptGroups += $group
      }
    }
    if ($keptGroups.Count -eq 0) {
      $root.hooks.PSObject.Properties.Remove($eventName)
    } else {
      $root.hooks.$eventName = $keptGroups
    }
  }
  Write-CodexHooksRoot $root
  Write-Host "removed codex devflow hooks: $codexHooksFile"
}

function Register-CodexMcp {
  if ($SkipCodexRegister) { return }
  if (-not $nodePath) {
    Write-Warning "node not found; register Codex MCP manually: codex mcp add devflow-context -- <node> <path>"
    return
  }
  $codexCommand = Get-Command codex -ErrorAction SilentlyContinue
  if (-not $codexCommand) {
    Write-Warning "codex CLI not found; register Codex MCP manually: codex mcp add devflow-context -- `"$nodePath`" `"$(Join-Path $codexAdapterDest 'context-mcp.mjs')`""
    return
  }
  $mcpScript = Join-Path $codexAdapterDest "context-mcp.mjs"
  $oldCodexHome = $env:CODEX_HOME
  $oldErrorActionPreference = $ErrorActionPreference
  try {
    $env:CODEX_HOME = $codexHome
    $ErrorActionPreference = "Continue"
    New-Item -ItemType Directory -Path $codexHome -Force | Out-Null
    $null = & $codexCommand.Source mcp add devflow-context -- $nodePath $mcpScript 2>&1
    if ($LASTEXITCODE -ne 0) {
      throw "codex mcp add failed with exit code $LASTEXITCODE"
    }
    Write-Host "registered codex mcp: devflow-context -> $mcpScript"
  } catch {
    Write-Warning "Codex MCP registration skipped: $($_.Exception.Message). Run: codex mcp add devflow-context -- `"$nodePath`" `"$mcpScript`""
  } finally {
    $ErrorActionPreference = $oldErrorActionPreference
    if ($null -eq $oldCodexHome) {
      Remove-Item Env:CODEX_HOME -ErrorAction SilentlyContinue
    } else {
      $env:CODEX_HOME = $oldCodexHome
    }
  }
}

function Unregister-CodexMcp {
  if ($SkipCodexRegister) { return }
  $codexCommand = Get-Command codex -ErrorAction SilentlyContinue
  if (-not $codexCommand) {
    Write-Warning "codex CLI not found; remove Codex MCP manually: codex mcp remove devflow-context"
    return
  }
  $oldCodexHome = $env:CODEX_HOME
  $oldErrorActionPreference = $ErrorActionPreference
  try {
    $env:CODEX_HOME = $codexHome
    $ErrorActionPreference = "Continue"
    $null = & $codexCommand.Source mcp remove devflow-context 2>&1
    if ($LASTEXITCODE -eq 0) {
      Write-Host "removed codex mcp: devflow-context"
    } else {
      Write-Warning "Codex MCP server devflow-context was not registered or could not be removed"
    }
  } finally {
    $ErrorActionPreference = $oldErrorActionPreference
    if ($null -eq $oldCodexHome) {
      Remove-Item Env:CODEX_HOME -ErrorAction SilentlyContinue
    } else {
      $env:CODEX_HOME = $oldCodexHome
    }
  }
}

function Install-CodexAdapter {
  if ((Test-Path -LiteralPath $codexAdapterDest) -and -not ((Test-Path -LiteralPath $codexMarker) -or $Force)) {
    Write-Warning "Skipping unmanaged Codex adapter directory: $codexAdapterDest (use -Force to replace)"
    $script:skippedCodex = $true
    return
  }
  New-Item -ItemType Directory -Path $codexAdapterDest -Force | Out-Null
  foreach ($file in $codexAdapterFiles) {
    Copy-Item -LiteralPath (Join-Path $codexAdapterSource $file) -Destination (Join-Path $codexAdapterDest $file) -Force
  }
  [System.IO.File]::WriteAllText($codexMarker, "managed_by: devflow`n", (New-Object System.Text.UTF8Encoding($false)))
  Write-Host "installed codex adapter: $codexAdapterDest"
  Install-CodexHooks
  Register-CodexMcp
}

function Remove-CodexAdapter {
  if (-not (Test-Path -LiteralPath $codexAdapterDest)) { return }
  if ((Test-Path -LiteralPath $codexMarker) -or $Force) {
    Remove-Item -LiteralPath $codexAdapterDest -Recurse -Force
    Write-Host "removed codex adapter: $codexAdapterDest"
  } else {
    Write-Warning "Kept unmanaged Codex adapter directory: $codexAdapterDest"
  }
}

function Assert-Path($path, $label) {
  if (Test-Path -LiteralPath $path) {
    Write-Host "ok   $label -> $path"
  } else {
    Write-Host "FAIL $label -> $path"
    $script:failures += $label
  }
}

function Verify-Installation {
  foreach ($skill in Get-SkillDirs) {
    if ($script:skippedSkills -contains $skill.Name) { continue }
    $destination = Join-Path $sharedSkills (Join-Path $skill.Name "SKILL.md")
    Assert-Path $destination "skill $($skill.Name)"
    if (Test-Path -LiteralPath $destination) {
      $head = Get-Content -LiteralPath $destination -TotalCount 8
      if ($head -contains $marker) {
        Write-Host "ok   managed marker $($skill.Name)"
      } else {
        Write-Host "FAIL managed marker $($skill.Name)"
        $script:failures += "marker $($skill.Name)"
      }
    }
  }
  if ($Targets -contains "pi") {
    Assert-Path $piExtension "pi extension"
  }
  if ($Targets -contains "codex" -and -not $script:skippedCodex) {
    foreach ($file in $codexAdapterFiles) {
      Assert-Path (Join-Path $codexAdapterDest $file) "codex $file"
    }
    if (-not $script:skippedCodexHooks) {
      Assert-Path $codexHooksFile "codex hooks"
      if (Test-Path -LiteralPath $codexHooksFile -PathType Leaf) {
        $hooksOk = $true
        try {
          $hooksRoot = Read-CodexHooksRoot
          foreach ($eventName in $codexHookEvents) {
            $eventFound = $false
            if (@($hooksRoot.hooks.PSObject.Properties.Name) -contains $eventName) {
              foreach ($group in @($hooksRoot.hooks.$eventName)) {
                foreach ($handler in @($group.hooks)) {
                  if (Test-DevflowHookHandler $handler) { $eventFound = $true }
                }
              }
            }
            if (-not $eventFound) { $hooksOk = $false }
          }
        } catch {
          $hooksOk = $false
        }
        if ($hooksOk) {
          Write-Host "ok   codex hook command"
        } else {
          Write-Host "FAIL codex hook command"
          $script:failures += "codex hook command"
        }
      }
    }
  }
  if ($failures.Count -gt 0) {
    throw "Verify failed: $($failures -join ', ')"
  }
  Write-Host "PASS verify"
}

Test-Source

if ($Uninstall) {
  Uninstall-SharedSkills
  if ($Targets -contains "pi") { Uninstall-PiExtension }
  if ($Targets -contains "codex") {
    Uninstall-CodexHooks
    Remove-CodexAdapter
    Unregister-CodexMcp
  }
} elseif ($Verify) {
  Verify-Installation
} else {
  Install-SharedSkills
  if ($Targets -contains "pi") { Install-PiExtension }
  if ($Targets -contains "codex") { Install-CodexAdapter }
  Verify-Installation
}

Write-Host "checker: $(Join-Path $source 'src\workflow-check.mjs')"
