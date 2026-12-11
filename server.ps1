$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add('http://localhost:8085/')
$listener.Start()
$root = $PSScriptRoot
Write-Host "Server running at http://localhost:8085/"

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $reqPath = $ctx.Request.Url.AbsolutePath.TrimStart('/')
  if ([string]::IsNullOrEmpty($reqPath)) { $reqPath = 'index.html' }
  $fullPath = Join-Path $root $reqPath
  if (Test-Path $fullPath -PathType Leaf) {
    $ext = [System.IO.Path]::GetExtension($fullPath).ToLower()
    $mime = switch ($ext) {
      '.html' { 'text/html; charset=utf-8' }
      '.css'  { 'text/css; charset=utf-8' }
      '.js'   { 'application/javascript; charset=utf-8' }
      '.json' { 'application/json; charset=utf-8' }
      '.jpg'  { 'image/jpeg' }
      '.jpeg' { 'image/jpeg' }
      '.png'  { 'image/png' }
      '.svg'  { 'image/svg+xml' }
      default { 'application/octet-stream' }
    }
    $bytes = [System.IO.File]::ReadAllBytes($fullPath)
    $ctx.Response.ContentType = $mime
    $ctx.Response.ContentLength64 = $bytes.Length
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  } else {
    $ctx.Response.StatusCode = 404
  }
  $ctx.Response.Close()
}
