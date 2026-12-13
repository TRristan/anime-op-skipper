# Servidor estático mínimo para las páginas de prueba (sirve la carpeta padre).
param([int]$Port = 8765)
$root = Split-Path -Parent $PSScriptRoot
$l = New-Object System.Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/")
$l.Start()
Write-Host "Sirviendo $root en http://localhost:$Port/"
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.css'='text/css'; '.png'='image/png'; '.json'='application/json'; '.svg'='image/svg+xml' }
while ($l.IsListening) {
  $ctx = $l.GetContext()
  $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/'))
  # Solo para exportar iconos: POST /save-icon/iconNN.png guarda el PNG en anime-op-skipper/icons.
  if ($ctx.Request.HttpMethod -eq 'POST' -and $rel -match '^save-icon/(icon\d{2,3}\.png)$') {
    $ms = New-Object IO.MemoryStream
    $ctx.Request.InputStream.CopyTo($ms)
    [IO.File]::WriteAllBytes((Join-Path $root "anime-op-skipper\icons\$($Matches[1])"), $ms.ToArray())
    $ctx.Response.StatusCode = 204
    $ctx.Response.Close()
    continue
  }
  $path = [IO.Path]::GetFullPath((Join-Path $root $rel))
  if ($path.StartsWith($root) -and (Test-Path $path -PathType Leaf)) {
    $bytes = [IO.File]::ReadAllBytes($path)
    $ct = $types[[IO.Path]::GetExtension($path)]
    if ($ct) { $ctx.Response.ContentType = $ct }
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  } else { $ctx.Response.StatusCode = 404 }
  $ctx.Response.Close()
}
