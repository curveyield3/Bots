param([switch]$CheckOnly)
$ErrorActionPreference='Stop'
$p=Join-Path $env:LOCALAPPDATA 'CurveYieldBridgeKeeper'
$key=Join-Path $p 'arbitrum-live-v2.json'
$secret=Join-Path $p 'arbitrum-live-v2.dpapi'
$expected=(Get-Content (Join-Path $p 'arbitrum-live-v2.address') -Raw).Trim()
if($expected -notmatch '^0x[0-9a-fA-F]{40}$'){throw 'Invalid enrolled keeper'}
$temp=Join-Path $p ([Guid]::NewGuid().ToString('N')+'.tmp')
try{
    $plain=ConvertFrom-SecureString (ConvertTo-SecureString ([IO.File]::ReadAllText($secret))) -AsPlainText
    [IO.File]::WriteAllText($temp,$plain)
    $plain=$null
    $account=(cast wallet address --keystore $key --password-file $temp 2>$null)
    if($LASTEXITCODE -or $account -ne $expected){throw 'Keeper key verification failed'}
    if($CheckOnly){Write-Output $account;return}
    $req=[Console]::In.ReadToEnd()|ConvertFrom-Json
    $outbox='0xf9fce1b2857e08d4cfaffd7274449b92e4ea5eea'
    if($req.chainId -ne 42161 -or $req.to -ne $outbox -or $req.from -ne $expected -or $req.value -ne '0x0' -or
       $req.data -notmatch '^0x08635a95(?:[0-9a-fA-F]{2}){288,8192}$' -or
       $req.gas -notmatch '^0x[0-9a-fA-F]{1,9}$' -or $req.maxFeePerGas -notmatch '^0x[0-9a-fA-F]{1,12}$' -or
       $req.maxPriorityFeePerGas -ne '0x0' -or $req.nonce -notmatch '^0x[0-9a-fA-F]{1,16}$'){
        throw 'Signer accepts only a bounded direct Arbitrum Outbox canary'
    }
    $g=[System.Numerics.BigInteger]::Parse(('0'+$req.gas.Substring(2)),[System.Globalization.NumberStyles]::HexNumber)
    $f=[System.Numerics.BigInteger]::Parse(('0'+$req.maxFeePerGas.Substring(2)),[System.Globalization.NumberStyles]::HexNumber)
    $n=[System.Numerics.BigInteger]::Parse(('0'+$req.nonce.Substring(2)),[System.Globalization.NumberStyles]::HexNumber)
    if($g -le 0 -or $f -le 0 -or $g*$f -gt [System.Numerics.BigInteger]100000000000000){throw 'Hard signer gas cap exceeded'}
    # Local transport: build/sign only. No eth_sendRawTransaction in this script.
    $raw=cast mktx --rpc-url 'https://arb1.arbitrum.io/rpc' --chain 42161 --nonce ($n.ToString()) --gas-limit ($g.ToString()) --gas-price ($f.ToString()) --priority-gas-price 0 --value 0 --keystore $key --password-file $temp $outbox $req.data 2>$null
    if($LASTEXITCODE -or $raw -notmatch '^0x(?:[0-9a-fA-F]{2})+$'){throw 'Keeper signing failed'}
    Write-Output $raw
} finally {if(Test-Path -LiteralPath $temp){Remove-Item -LiteralPath $temp -Force}}
