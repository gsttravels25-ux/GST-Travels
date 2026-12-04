$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
    $payload = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $manager = New-Object -ComObject WIA.DeviceManager
    $devices = @($manager.DeviceInfos | Where-Object { $_.Type -eq 1 })
    if ($payload.mode -eq 'devices') {
        $result = @($devices | ForEach-Object {
            $deviceName = [string]$_.DeviceID
            foreach ($property in $_.Properties) {
                if ($property.Name -eq 'Name') { $deviceName = [string]$property.Value }
            }
            @{ id = [string]$_.DeviceID; name = $deviceName }
        })
        @{ devices = $result } | ConvertTo-Json -Compress -Depth 6
        exit 0
    }
    if ($payload.mode -ne 'scan') { throw 'Unknown scanner command.' }
    $info = $devices | Where-Object { [string]$_.DeviceID -eq [string]$payload.deviceId } | Select-Object -First 1
    if ($null -eq $info) { throw 'The scanner is no longer connected. Detect scanners again.' }
    $device = $info.Connect()
    $item = $device.Items.Item(1)
    # Ask for 200 DPI and the chosen intent; some drivers use their own defaults.
    foreach ($property in $item.Properties) {
        try {
            if ($property.PropertyID -eq 6147 -or $property.PropertyID -eq 6148) { $property.Value = 200 }
            if ($property.PropertyID -eq 6146) { $property.Value = $(if ($payload.color -eq 'Grayscale') { 2 } else { 1 }) }
        } catch { }
    }
    $jpeg = '{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}'
    $image = $item.Transfer($jpeg)
    # A WIA driver may return its preferred format instead of the requested JPEG.
    $processor = New-Object -ComObject WIA.ImageProcess
    $processor.Filters.Add($processor.FilterInfos.Item('Convert').FilterID)
    $processor.Filters.Item(1).Properties.Item('FormatID').Value = $jpeg
    try { $processor.Filters.Item(1).Properties.Item('Quality').Value = 80 } catch { }
    $image = $processor.Apply($image)
    $bytes = [byte[]]$image.FileData.BinaryData
    if ($bytes.Length -gt 3145728) { throw 'The scan is larger than 3 MB. Try grayscale or upload a smaller scan from your scanner software.' }
    @{ filename = ('scan-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.jpg'); mime = 'image/jpeg'; base64 = [Convert]::ToBase64String($bytes) } | ConvertTo-Json -Compress
} catch {
    $message = 'Windows could not complete the scanner request. Check the connection, paper and WIA scanner driver.'
    if ($_.Exception.Message -like 'The scan is larger*' -or $_.Exception.Message -like 'The scanner is no longer*') { $message = $_.Exception.Message }
    @{ error = $message } | ConvertTo-Json -Compress
    exit 1
}
