param([ValidateSet('dev','build','lint','preview','test','test:contracts','test:sessions','test:v15','test:v17','test:v18','test:v20','test:v21','install')][string]$Task = 'dev')
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$nodeRoot = if ($env:NVM_HOME -and (Test-Path (Join-Path $env:NVM_HOME 'v22.23.2\node.exe'))) {
    Join-Path $env:NVM_HOME 'v22.23.2'
} else {
    Split-Path (Get-Command node).Source -Parent
}
$nodePath = Join-Path $nodeRoot 'node.exe'
$versionText = & $nodePath --version
$versionValue = [version]($versionText.TrimStart('v'))
if ($versionValue -lt [version]'22.12.0') { throw '请安装 Node 22.12+，推荐 .nvmrc 指定的 22.23.2。' }
$pnpmPath = Join-Path $nodeRoot 'node_modules\pnpm\bin\pnpm.mjs'
if (-not (Test-Path -LiteralPath $pnpmPath)) { throw '请在所选 Node 环境中安装 pnpm 11.21.0。' }
$previousPath = $env:PATH
Push-Location $projectRoot
try {
    # 仅当前进程/子进程使用Node 22，不执行nvm use或改变系统默认。
    $env:PATH = $nodeRoot + ';' + $previousPath
    if ($Task -eq 'install') { & $nodePath $pnpmPath install --frozen-lockfile }
    else { & $nodePath $pnpmPath run $Task }
    if ($LASTEXITCODE -ne 0) { throw ('pnpm任务失败，退出码：' + $LASTEXITCODE) }
} finally {
    Pop-Location
    $env:PATH = $previousPath
}
