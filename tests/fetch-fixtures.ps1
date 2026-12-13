# Descarga las páginas de AnimeFillerList que usan las pruebas (tests/fixtures/).
# No se incluyen en el repositorio porque son contenido de terceros.
$dir = Join-Path $PSScriptRoot 'fixtures'
New-Item -ItemType Directory -Force $dir | Out-Null
$pages = @{ 'shows.html' = 'https://www.animefillerlist.com/shows'; 'naruto.html' = 'https://www.animefillerlist.com/shows/naruto' }
foreach ($name in $pages.Keys) {
  Invoke-WebRequest -UseBasicParsing -Uri $pages[$name] -OutFile (Join-Path $dir $name)
  Write-Host "Descargado $name"
}
